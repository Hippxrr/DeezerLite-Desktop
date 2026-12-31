//! Nouvelle version de l'app sur GitHub : rien d'autre ne prévient, l'app n'est dans aucun magasin. Une seule petite demande, sans
//! compte ni cookie : GitHub ne voit que l'adresse IP et la version de l'app. Comparée à la dernière release publiée, pas aux builds
//! de main.

use serde::Deserialize;

use crate::genius::UA;
use crate::{DeezerClient, Result};

const LATEST: &str = "https://api.github.com/repos/Hippxrr/DeezerLite-Desktop/releases/latest";

/// La dernière version publiée.
#[derive(Debug, Clone)]
pub struct Release {
    /// Sans le « v » de l'étiquette.
    pub version: String,
    /// Ses nouveautés (le texte de la release).
    pub notes: String,
    /// Adresses de ses fichiers.
    pub files: Vec<String>,
}

#[derive(Deserialize)]
struct RawRelease {
    tag_name: String,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    assets: Vec<RawFile>,
}

#[derive(Deserialize)]
struct RawFile {
    browser_download_url: String,
}

impl From<RawRelease> for Release {
    fn from(r: RawRelease) -> Self {
        Self {
            version: r.tag_name.trim_start_matches('v').to_owned(),
            notes: r.body.unwrap_or_default().trim().to_owned(),
            files: r.assets.into_iter().map(|f| f.browser_download_url).collect(),
        }
    }
}

/// Comparé nombre par nombre : « 3.10.0 » vient après « 3.9.1 ». Une version compilée plus récente que la dernière publiée est à
/// jour.
pub fn is_newer(latest: &str, current: &str) -> bool {
    let numbers = |v: &str| v.split('.').map(|n| n.parse().unwrap_or(0)).collect::<Vec<u32>>();
    numbers(latest) > numbers(current)
}

impl DeezerClient {
    pub async fn latest_release(&self) -> Result<Release> {
        let raw: RawRelease = self
            .bare_http()
            .get(LATEST)
            .header(reqwest::header::USER_AGENT, UA)
            .header(reqwest::header::ACCEPT, "application/vnd.github+json")
            .timeout(std::time::Duration::from_secs(10))
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        Ok(raw.into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_are_compared_number_by_number() {
        assert!(is_newer("3.10.0", "3.9.1") && is_newer("3.1.2", "3.1.1") && is_newer("4.0.0", "3.9.9"));
        assert!(!is_newer("3.1.1", "3.1.1") && !is_newer("3.1.1", "3.2.0"));
    }

    #[test]
    fn a_release_is_read_even_without_notes_or_files() {
        let full: RawRelease = serde_json::from_str(r#"{ "tag_name": "v3.2.0", "body": "NEW\n---\n", "assets": [{ "browser_download_url": "https://example.com/a.dmg", "size": 1 }] }"#).unwrap();
        let r = Release::from(full);
        assert_eq!((r.version.as_str(), r.notes.as_str(), r.files.len()), ("3.2.0", "NEW\n---", 1));
        let bare: RawRelease = serde_json::from_str(r#"{ "tag_name": "v3.2.0", "body": null }"#).unwrap();
        assert!(Release::from(bare).notes.is_empty());
    }

    /// Vraie demande à GitHub, sans compte : `cargo test -p dz-api -- --ignored github`.
    #[tokio::test]
    #[ignore]
    async fn github_answers_with_the_installers() {
        let r = DeezerClient::new().unwrap().latest_release().await.unwrap();
        assert!(r.files.iter().any(|f| f.ends_with("-setup.exe")) && r.files.iter().any(|f| f.ends_with(".dmg")));
        assert!(!is_newer(&r.version, &r.version) && !r.notes.is_empty());
    }
}
