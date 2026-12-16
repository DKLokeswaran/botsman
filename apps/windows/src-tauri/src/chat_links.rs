// Links that open a bot's chat, such as `botsman://chat/<bot id>`. An alert's notification carries one, and Windows
// starts the app with it on a click, even after the app has quit.
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, Runtime, State, Url};
use tauri_plugin_deep_link::DeepLinkExt;

// Tells the window that a link is waiting.
const CHAT_LINK_EVENT: &str = "chat-link";

// The last link opened, until the window takes it. At launch the link arrives before the window can listen.
#[derive(Default)]
pub struct ChatLinks {
    waiting: Mutex<Option<String>>,
}

// The link that opens a bot's chat. The scheme comes from the app's config, where a preview app has its own.
pub fn chat_link<R: Runtime>(app: &AppHandle<R>, bot_id: &str) -> Option<String> {
    let scheme = app.config().plugins.0.get("deep-link")?.pointer("/desktop/schemes/0")?.as_str()?;
    Some(format!("{scheme}://chat/{bot_id}"))
}

// Keeps the link the app was started with, and each one opened while it runs.
pub fn watch<R: Runtime>(app: &AppHandle<R>) {
    if let Ok(Some(urls)) = app.deep_link().get_current() {
        keep(app, urls);
    }
    let handle = app.clone();
    app.deep_link().on_open_url(move |event| keep(&handle, event.urls()));
}

fn keep<R: Runtime>(app: &AppHandle<R>, urls: Vec<Url>) {
    *app.state::<ChatLinks>().waiting.lock().unwrap() = urls.into_iter().next().map(String::from);
    let _ = app.emit(CHAT_LINK_EVENT, ());
}

#[tauri::command]
pub fn take_chat_link(links: State<ChatLinks>) -> Option<String> {
    links.waiting.lock().unwrap().take()
}
