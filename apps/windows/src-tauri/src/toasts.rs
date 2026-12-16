// The app's notifications, sent straight to Windows so that an approval's can be taken down once it is settled.
use std::collections::HashSet;
use tauri::{AppHandle, Runtime};
use windows::core::{h, Result, HSTRING};
use windows::Data::Xml::Dom::XmlDocument;
use windows::UI::Notifications::{ToastNotification, ToastNotificationHistory, ToastNotificationManager, ToastTemplateType};

// The group every approval's notification is in. Its tag in the group is the approval's id.
const APPROVALS: &str = "approvals";

// Windows knows a program it didn't install only by an id that is already registered, and PowerShell's always is.
const UNINSTALLED_APP_ID: &str = "{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe";

// Shows a notification.
pub fn show<R: Runtime>(app: &AppHandle<R>, title: &str, body: &str) -> Result<()> {
    send(&app_id(app), &toast(title, body)?)
}

// Shows an approval's notification. The server sends a waiting approval again after it restarts, so one that is still
// in the notification centre is left as it is.
pub fn show_approval<R: Runtime>(app: &AppHandle<R>, approval_id: &str, title: &str, body: &str) -> Result<()> {
    let app_id = app_id(app);
    let shown = history().and_then(|history| shown_approvals(&history, &app_id)).unwrap_or_default();
    if shown.iter().any(|id| id == approval_id) {
        return Ok(());
    }
    let toast = toast(title, body)?;
    toast.SetGroup(&HSTRING::from(APPROVALS))?;
    toast.SetTag(&HSTRING::from(approval_id))?;
    send(&app_id, &toast)
}

// Takes down the notification of every approval that no longer waits for the owner.
pub fn remove_settled<R: Runtime>(app: &AppHandle<R>, waiting_ids: &[String]) -> Result<()> {
    let app_id = app_id(app);
    let history = history()?;
    let waiting: HashSet<&str> = waiting_ids.iter().map(String::as_str).collect();
    for approval_id in shown_approvals(&history, &app_id)? {
        if !waiting.contains(approval_id.as_str()) {
            history.RemoveGroupedTagWithId(&HSTRING::from(approval_id), &HSTRING::from(APPROVALS), &app_id)?;
        }
    }
    Ok(())
}

fn history() -> Result<ToastNotificationHistory> {
    ToastNotificationManager::History()
}

// The approvals whose notifications Windows still holds, including those from before the app last started.
fn shown_approvals(history: &ToastNotificationHistory, app_id: &HSTRING) -> Result<Vec<String>> {
    let mut approval_ids = Vec::new();
    for toast in history.GetHistoryWithId(app_id)? {
        if toast.Group()? == APPROVALS {
            approval_ids.push(toast.Tag()?.to_string_lossy());
        }
    }
    Ok(approval_ids)
}

// A silent notification with a title and one text under it.
fn toast(title: &str, body: &str) -> Result<ToastNotification> {
    let xml = ToastNotificationManager::GetTemplateContent(ToastTemplateType::ToastText02)?;
    let texts = xml.GetElementsByTagName(h!("text"))?;
    for (index, text) in [title, body].into_iter().enumerate() {
        texts.Item(index as u32)?.AppendChild(&xml.CreateTextNode(&HSTRING::from(text))?)?;
    }
    silence(&xml)?;
    ToastNotification::CreateToastNotification(&xml)
}

fn silence(xml: &XmlDocument) -> Result<()> {
    let audio = xml.CreateElement(h!("audio"))?;
    audio.SetAttribute(h!("silent"), h!("true"))?;
    xml.DocumentElement()?.AppendChild(&audio)?;
    Ok(())
}

fn send(app_id: &HSTRING, toast: &ToastNotification) -> Result<()> {
    ToastNotificationManager::CreateToastNotifierWithId(app_id)?.Show(toast)
}

// The id the installer registers for the app, which its notifications are listed under.
fn app_id<R: Runtime>(app: &AppHandle<R>) -> HSTRING {
    if tauri::is_dev() {
        return HSTRING::from(UNINSTALLED_APP_ID);
    }
    HSTRING::from(&app.config().identifier)
}
