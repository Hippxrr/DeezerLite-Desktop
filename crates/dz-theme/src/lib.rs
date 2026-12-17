//! Moteur de thèmes : `theme.toml` (variables + layout) + CSS utilisateur, avec hot-reload.
//!
//! Dossier utilisateur attendu :
//! ```text
//! <dossier de configuration de l'application>/
//!   theme.toml   # [vars] accent="#a238ff" ... ; layout = "normal" | "mini" | "borderless"
//!   theme.css    # CSS libre (optionnel)
//! ```

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

use notify::RecursiveMode;
use notify_debouncer_mini::{new_debouncer, Debouncer};
use serde::Deserialize;

#[derive(Debug, thiserror::Error)]
pub enum ThemeError {
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
    #[error("toml: {0}")]
    Toml(#[from] toml::de::Error),
    #[error("watcher: {0}")]
    Watch(#[from] notify::Error),
    #[error("valeur CSS refusée pour `{0}`")]
    BadValue(String),
}

#[derive(Debug, Default, Deserialize)]
struct ThemeConfig {
    #[serde(default)]
    layout: Option<String>,
    #[serde(default)]
    vars: BTreeMap<String, String>,
}

pub struct ThemeEngine {
    dir: PathBuf,
}

/// Garde le watcher en vie ; le dropper arrête le hot-reload.
pub struct ThemeWatcher(#[allow(dead_code)] Debouncer<notify::RecommendedWatcher>);

impl ThemeEngine {
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        Self { dir: dir.into() }
    }

    /// CSS final : `:root{--var:...}` généré depuis le TOML, `data-layout`, puis CSS libre.
    pub fn load(&self) -> Result<String, ThemeError> {
        let cfg: ThemeConfig = match std::fs::read_to_string(self.dir.join("theme.toml")) {
            Ok(s) => toml::from_str(&s)?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => ThemeConfig::default(),
            Err(e) => return Err(e.into()),
        };

        let mut css = String::from(":root{");
        for (k, v) in &cfg.vars {
            if !is_safe_ident(k) || !is_safe_value(v) {
                return Err(ThemeError::BadValue(k.clone()));
            }
            css.push_str(&format!("--{k}:{v};"));
        }
        css.push('}');

        // Le layout est aussi exposé via une variable pour que le JS puisse poser data-layout.
        let layout = cfg.layout.as_deref().unwrap_or("normal");
        if !matches!(layout, "normal" | "mini" | "borderless") {
            return Err(ThemeError::BadValue("layout".into()));
        }
        css.push_str(&format!(":root{{--layout:\"{layout}\";}}"));

        match std::fs::read_to_string(self.dir.join("theme.css")) {
            Ok(user) => css.push_str(&user),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(e.into()),
        }
        Ok(css)
    }

    /// Surveille le dossier (debounce 150 ms) et appelle `on_change` avec le CSS recompilé.
    pub fn watch<F>(&self, on_change: F) -> Result<ThemeWatcher, ThemeError>
    where
        F: Fn(Result<String, ThemeError>) + Send + 'static,
    {
        let engine = ThemeEngine::new(self.dir.clone());
        let mut debouncer = new_debouncer(Duration::from_millis(150), move |res: notify_debouncer_mini::DebounceEventResult| {
            // Le dossier contient aussi les écoutes, les pochettes réparées… réécrites pendant la lecture : avant, chacune
            // rechargeait le thème et faisait recalculer toute l'interface (toutes les 10 s environ en lecture).
            let theme_file = |p: &Path| matches!(p.file_name().and_then(|n| n.to_str()), Some("theme.toml" | "theme.css"));
            if res.is_ok_and(|evs| evs.iter().any(|e| theme_file(&e.path))) {
                on_change(engine.load());
            }
        })?;
        debouncer.watcher().watch(Path::new(&self.dir), RecursiveMode::NonRecursive)?;
        Ok(ThemeWatcher(debouncer))
    }
}

fn is_safe_ident(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// Refuse tout ce qui permettrait de sortir de la déclaration ou de charger du réseau.
fn is_safe_value(s: &str) -> bool {
    let l = s.to_ascii_lowercase();
    !s.contains(['{', '}', ';', '<', '>', '\\']) && !l.contains("url(") && !l.contains("@import")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_injection() {
        assert!(!is_safe_value("red;} body{display:none"));
        assert!(!is_safe_value("url(http://x)"));
        assert!(is_safe_value("#a238ff"));
    }
}
