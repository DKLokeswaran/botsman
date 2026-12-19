// Windows notifications. A click opens the notification's link, which Windows does itself, so it also works from the
// notification center and after the app has quit.
use tauri::{AppHandle, Runtime};

#[cfg(windows)]
pub fn show<R: Runtime>(app: &AppHandle<R>, body: &str, link: Option<&str>) {
    // The product name, so a preview app's notifications say Botsman Preview.
    let _ = toast::show(app_id(app), &app.package_info().name, body, link);
}

// The app ships only for Windows. Elsewhere it only has to compile.
#[cfg(not(windows))]
pub fn show<R: Runtime>(_app: &AppHandle<R>, _body: &str, _link: Option<&str>) {}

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

    pub fn show(app_id: &str, title: &str, body: &str, link: Option<&str>) -> Result<()> {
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
        let notification = ToastNotification::CreateToastNotification(&document)?;
        ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(app_id))?.Show(&notification)
    }
}
