use serde::Serialize;
use tauri::{Manager, ResourceId, Url, Webview};
use tauri_plugin_updater::{Error, UpdaterExt};

// A newer build, in the shape the updater plugin's JavaScript `Update` class takes. `rid` is the build's handle, which
// that class passes back to download and install it.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FoundUpdate {
    rid: ResourceId,
    current_version: String,
    version: String,
    raw_json: serde_json::Value,
}

// Looks for a newer build in the manifest at `feed`, the one for the release track the owner chose. A feed with nothing
// published yet has no newer build.
#[tauri::command]
pub async fn check_for_update(webview: Webview, feed: Url) -> Result<Option<FoundUpdate>, String> {
    let updater = webview.updater_builder().endpoints(vec![feed]).and_then(|builder| builder.build()).map_err(|error| error.to_string())?;
    let found = match updater.check().await {
        Err(Error::ReleaseNotFound) => None,
        result => result.map_err(|error| error.to_string())?,
    };
    Ok(found.map(|update| FoundUpdate {
        current_version: update.current_version.clone(),
        version: update.version.clone(),
        raw_json: update.raw_json.clone(),
        rid: webview.resources_table().add(update),
    }))
}
