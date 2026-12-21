// Windows notifications. A click opens the notification's link, which Windows does itself, so it also works from the
// notification center and after the app has quit. An approval's notification can be found again and taken down.
use tauri::{AppHandle, Runtime};

#[cfg(windows)]
pub fn show<R: Runtime>(app: &AppHandle<R>, body: &str, link: Option<&str>) {
    let _ = toast::show(app_id(app), title(app), body, link);
}

// Shows an approval's notification. The server sends a waiting approval again after it restarts, so one that is still
// in the notification center is left as it is.
#[cfg(windows)]
pub fn show_approval<R: Runtime>(app: &AppHandle<R>, approval_id: &str, body: &str, link: Option<&str>) {
    let _ = toast::show_approval(app_id(app), approval_id, title(app), body, link);
}

// Takes down the notification of every approval that no longer waits for the owner.
#[cfg(windows)]
pub fn remove_settled<R: Runtime>(app: &AppHandle<R>, waiting_ids: &[String]) {
    let _ = toast::remove_settled(app_id(app), waiting_ids);
}

// The app ships only for Windows. Elsewhere it only has to compile.
#[cfg(not(windows))]
pub fn show<R: Runtime>(_app: &AppHandle<R>, _body: &str, _link: Option<&str>) {}

#[cfg(not(windows))]
pub fn show_approval<R: Runtime>(_app: &AppHandle<R>, _approval_id: &str, _body: &str, _link: Option<&str>) {}

#[cfg(not(windows))]
pub fn remove_settled<R: Runtime>(_app: &AppHandle<R>, _waiting_ids: &[String]) {}

// The product name, so a preview app's notifications say Botsman Preview.
#[cfg(windows)]
fn title<R: Runtime>(app: &AppHandle<R>) -> &str {
    &app.package_info().name
}

// Windows shows notifications only for an installed app, so a development run borrows PowerShell's id.
#[cfg(windows)]
fn app_id<R: Runtime>(app: &AppHandle<R>) -> &str {
    if tauri::is_dev() {
        return r"{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe";
    }
    &app.config().identifier
}

#[cfg(windows)]
mod toast {
    use windows::core::{h, Result, HSTRING};
    use windows::Data::Xml::Dom::XmlDocument;
    use windows::UI::Notifications::{ToastNotification, ToastNotificationManager};

    const TEMPLATE: &str = r#"<toast><visual><binding template="ToastGeneric"><text/><text/></binding></visual><audio silent="true"/></toast>"#;

    // The group every approval's notification is in. Its tag in the group is the approval's id.
    const APPROVALS: &str = "approvals";

    pub fn show(app_id: &str, title: &str, body: &str, link: Option<&str>) -> Result<()> {
        send(app_id, &build(title, body, link)?)
    }

    pub fn show_approval(app_id: &str, approval_id: &str, title: &str, body: &str, link: Option<&str>) -> Result<()> {
        if shown_approvals(app_id).unwrap_or_default().iter().any(|id| id == approval_id) {
            return Ok(());
        }
        let notification = build(title, body, link)?;
        notification.SetGroup(&HSTRING::from(APPROVALS))?;
        notification.SetTag(&HSTRING::from(approval_id))?;
        send(app_id, &notification)
    }

    pub fn remove_settled(app_id: &str, waiting_ids: &[String]) -> Result<()> {
        let history = ToastNotificationManager::History()?;
        for approval_id in shown_approvals(app_id)? {
            if !waiting_ids.contains(&approval_id) {
                history.RemoveGroupedTagWithId(&HSTRING::from(approval_id), &HSTRING::from(APPROVALS), &HSTRING::from(app_id))?;
            }
        }
        Ok(())
    }

    // The approvals whose notifications Windows still holds, including those from before the app last started.
    fn shown_approvals(app_id: &str) -> Result<Vec<String>> {
        let mut approval_ids = Vec::new();
        for notification in ToastNotificationManager::History()?.GetHistoryWithId(&HSTRING::from(app_id))? {
            if notification.Group()? == APPROVALS {
                approval_ids.push(notification.Tag()?.to_string_lossy());
            }
        }
        Ok(approval_ids)
    }

    fn build(title: &str, body: &str, link: Option<&str>) -> Result<ToastNotification> {
        let document = XmlDocument::new()?;
        document.LoadXml(&HSTRING::from(TEMPLATE))?;
        let lines = document.GetElementsByTagName(h!("text"))?;
        lines.Item(0)?.SetInnerText(&HSTRING::from(title))?;
        lines.Item(1)?.SetInnerText(&HSTRING::from(body))?;
        if let Some(link) = link {
            let toast = document.DocumentElement()?;
            toast.SetAttribute(h!("activationType"), h!("protocol"))?;
            toast.SetAttribute(h!("launch"), &HSTRING::from(link))?;
        }
        ToastNotification::CreateToastNotification(&document)
    }

    fn send(app_id: &str, notification: &ToastNotification) -> Result<()> {
        ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(app_id))?.Show(notification)
    }
}
