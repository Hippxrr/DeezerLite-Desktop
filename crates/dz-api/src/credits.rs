//! Crédits d'un titre selon Deezer (artistes, composition, paroles, production…).

use serde::Serialize;
use serde_json::{json, Value};

use crate::{DeezerClient, Result};

#[derive(Debug, Clone, Serialize)]
pub struct CreditRole {
    pub role: String,
    pub names: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Credits {
    pub roles: Vec<CreditRole>,
    pub label: Option<String>,
    pub release_date: Option<String>,
}

impl DeezerClient {
    /// Le label n'est donné qu'avec l'album, demandé en même temps ; sans lui, les crédits s'affichent quand même.
    pub async fn credits(&self, id: i64, album: u64) -> Result<Credits> {
        let (song, sheet) = (json!({ "sng_id": id.to_string() }), json!({ "alb_id": album.to_string() }));
        let (v, a) = futures_util::join!(self.gw::<Value>("song.getData", &song), self.gw::<Value>("album.getData", &sheet));
        let mut credits = parse_credits(&v?);
        credits.label = credits.label.or_else(|| parse_credits(&a.ok()?).label);
        Ok(credits)
    }
}

/// Rôles de `SNG_CONTRIBUTORS`, dans l'ordre d'affichage : nom en français, puis les clés de Deezer (sans espace ni « _ », voir
/// `parse_credits`). Relevées sur de vrais titres : avant, « masteringengineer » s'affichait tel quel.
const CREDIT_ROLES: &[(&str, &[&str])] = &[
    ("Artiste", &["mainartist", "artist"]),
    ("Featuring", &["featuring"]),
    ("Composition", &["composer"]),
    ("Paroles", &["author", "lyricist"]),
    ("Production", &["producer", "coproducer", "studioproducer", "additionalproducer", "assistantproducer"]),
    ("Production exécutive", &["executiveproducer"]),
    ("Beatmaker", &["beatmaker"]),
    ("Voix", &["vocalist", "additionalvocalist", "bassvocalist"]),
    ("Chœurs", &["backgroundvocalist"]),
    ("Direction d'orchestre", &["conductor"]),
    ("Orchestre", &["orchestra", "orchestramember"]),
    ("Programmation", &["programmer", "drumprogrammer", "keyboardsprogrammer"]),
    ("Arrangement", &["arranger", "coarranger", "rhythmarranger", "vocalarranger", "workarranger"]),
    ("Mixage", &["mixer", "mixingengineer", "mixingsecondengineer", "additionalmixingengineer"]),
    ("Ingénieur du son", &["engineer", "recordingengineer", "recordingsecondengineer", "assistantengineer", "balanceengineer", "digitaleditingengineer"]),
    ("Mastering", &["masteringengineer"]),
    ("Édition", &["musicpublisher"]),
];

fn parse_credits(v: &Value) -> Credits {
    let names = |x: &Value| -> Vec<String> {
        x.as_array()
            .map(|a| a.iter().filter_map(|n| n.as_str()).map(str::trim).filter(|n| !n.is_empty()).map(str::to_owned).collect())
            .unwrap_or_default()
    };
    let mut roles: Vec<CreditRole> = Vec::new();
    let mut push = |role: &str, list: Vec<String>| {
        if list.is_empty() {
            return;
        }
        // Deux clés pour le même rôle (author / lyricist) : une seule ligne, sans doublon.
        if let Some(r) = roles.iter_mut().find(|r| r.role == role) {
            for n in list {
                if !r.names.contains(&n) {
                    r.names.push(n);
                }
            }
        } else {
            roles.push(CreditRole { role: role.to_owned(), names: list });
        }
    };
    if let Some(map) = v.get("SNG_CONTRIBUTORS").and_then(|c| c.as_object()) {
        let plain = |key: &str| key.replace(['_', ' '], "");
        for (label, keys) in CREDIT_ROLES {
            for (_, list) in map.iter().filter(|(key, _)| keys.contains(&plain(key).as_str())) {
                push(label, names(list));
            }
        }
        // Rôles que l'on ne connaît pas : affichés tels quels, après les autres.
        for (key, list) in map {
            if !CREDIT_ROLES.iter().any(|(_, keys)| keys.contains(&plain(key).as_str())) {
                let mut label = key.replace('_', " ");
                if let Some(first) = label.get(0..1) {
                    label = first.to_uppercase() + &label[1..];
                }
                push(&label, names(list));
            }
        }
    }
    let text = |k: &str| v.get(k).and_then(|x| x.as_str()).map(str::trim).filter(|x| !x.is_empty()).map(str::to_owned);
    Credits {
        roles,
        label: text("LABEL_NAME"),
        release_date: crate::pick_release_date(
            ["ORIGINAL_RELEASE_DATE", "DIGITAL_RELEASE_DATE", "PHYSICAL_RELEASE_DATE"].map(|k| v.get(k).and_then(Value::as_str)),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn credits_are_ordered_merged_and_cleaned() {
        let v = serde_json::json!({
            "SNG_CONTRIBUTORS": {
                "producer": ["Prod A"],
                "main_artist": ["Artiste"],
                "author": ["Auteur"],
                "lyricist": ["Auteur", "Autre"],
                "artist": ["Artiste"],
                "mixingengineer": ["Mix A"],
                "mixing_second_engineer": ["Mix B"],
                "vocal_coach": [" Coach "],
                "composer": []
            },
            "LABEL_NAME": "Label",
            "ORIGINAL_RELEASE_DATE": "0000-00-00",
            "PHYSICAL_RELEASE_DATE": "2024-01-02"
        });
        let c = parse_credits(&v);
        let roles: Vec<_> = c.roles.iter().map(|r| r.role.as_str()).collect();
        assert_eq!(roles, ["Artiste", "Paroles", "Production", "Mixage", "Vocal coach"]);
        assert_eq!(c.roles[1].names, ["Auteur", "Autre"]);
        assert_eq!((c.roles[0].names.len(), c.roles[3].names.len()), (1, 2));
        assert_eq!(c.roles[4].names, ["Coach"]);
        assert_eq!(c.label.as_deref(), Some("Label"));
        assert_eq!(c.release_date.as_deref(), Some("2024-01-02"));
    }

    #[test]
    fn missing_credits_give_empty_roles() {
        let c = parse_credits(&serde_json::json!({}));
        assert!(c.roles.is_empty() && c.label.is_none() && c.release_date.is_none());
    }
}
