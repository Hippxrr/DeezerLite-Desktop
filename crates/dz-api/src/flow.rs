//! Titres et artistes à ne plus recommander dans Flow. Tout est enregistré sur le compte Deezer, donc valable aussi
//! dans l'app officielle.
use crate::{catalog::{image, vi, vs}, cover::pipe_data, DeezerClient, DeezerError, Result};
use serde::Serialize;
use serde_json::{json, Value};

const BAN: &str = "mutation BanTrack($id: String!) { result: banTrackFromRecommendation(trackId: $id) { status } }";
const UNBAN: &str = "mutation UnbanTrack($id: String!) { result: unbanTrackFromRecommendation(trackId: $id) { status } }";
const BAN_ARTIST: &str = "mutation BanArtist($id: String!) { result: banArtistFromRecommendation(artistId: $id) { status } }";
const UNBAN_ARTIST: &str = "mutation UnbanArtist($id: String!) { result: unbanArtistFromRecommendation(artistId: $id) { status } }";
/// Titres et artistes refusés, chacun avec sa page suivante.
const REFUSED: &str = "query Refused($withTracks: Boolean!, $withArtists: Boolean!, $tracksAfter: String, $artistsAfter: String) { me { bannedFromRecommendation { tracks(first: 50, after: $tracksAfter) @include(if: $withTracks) { edges { node { id title contributors(first: 3) { edges { node { ... on Artist { name } } } } album { cover { md5 } } } } pageInfo { hasNextPage endCursor } } artists(first: 50, after: $artistsAfter) @include(if: $withArtists) { edges { node { id name picture { md5 } } } pageInfo { hasNextPage endCursor } } } } }";

/// Un titre ou un artiste refusé (« Je n'aime pas »).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Refused {
    pub id: i64,
    pub title: String,
    /// Artistes d'un titre ; vide pour un artiste.
    pub subtitle: String,
    pub picture: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct RefusedList {
    pub tracks: Vec<Refused>,
    pub artists: Vec<Refused>,
}

/// Une page de titres ou d'artistes refusés. Sans nom (retiré de Deezer) : laissé de côté.
fn refused_page(list: &Value) -> Vec<Refused> {
    let edges = list.get("edges").and_then(Value::as_array).map_or(&[][..], Vec::as_slice);
    edges.iter().filter_map(|e| {
        let n = e.get("node")?;
        let names = n.pointer("/contributors/edges").and_then(Value::as_array).map_or(&[][..], Vec::as_slice);
        let artist = n.get("name").is_some();
        let found = Refused {
            id: vi(n, "id"),
            title: vs(n, if artist { "name" } else { "title" }),
            subtitle: names.iter().filter_map(|c| c.pointer("/node/name")?.as_str()).collect::<Vec<_>>().join(", "),
            picture: if artist { image("artist", &vs(n.get("picture")?, "md5"), 250) } else { n.pointer("/album/cover").and_then(|c| image("cover", &vs(c, "md5"), 250)) },
        };
        (found.id > 0 && !found.title.is_empty()).then_some(found)
    }).collect()
}

/// Repère de la page suivante, s'il y en a une.
fn next_page(list: &Value) -> Option<Value> {
    let info = list.get("pageInfo")?;
    (info["hasNextPage"].as_bool() == Some(true) && info["endCursor"].is_string()).then(|| info["endCursor"].clone())
}

impl DeezerClient {
    /// « Je n'aime pas » : Deezer ne recommande plus ce titre (`banned`), ou de nouveau.
    pub async fn ban_track(&self, id: i64, banned: bool) -> Result<()> {
        let (name, query) = if banned { ("BanTrack", BAN) } else { ("UnbanTrack", UNBAN) };
        self.ban(name, query, id).await
    }

    async fn ban(&self, name: &str, query: &str, id: i64) -> Result<()> {
        let data = self.pipe(name, query, json!({ "id": id.to_string() })).await?;
        if data.pointer("/result/status").and_then(Value::as_bool) == Some(true) { Ok(()) } else { Err(DeezerError::Gateway("Deezer a refusé la modification".into())) }
    }

    /// Pareil pour tous les titres d'un artiste.
    pub async fn ban_artist(&self, id: i64, banned: bool) -> Result<()> {
        let (name, query) = if banned { ("BanArtist", BAN_ARTIST) } else { ("UnbanArtist", UNBAN_ARTIST) };
        self.ban(name, query, id).await
    }

    /// Tous les titres et artistes refusés, ici ou dans l'app officielle (au plus 2000 de chaque).
    pub async fn refused(&self) -> Result<RefusedList> {
        let mut out = RefusedList::default();
        // Repère de la page à demander ; `None` : liste finie.
        let (mut tracks, mut artists) = (Some(Value::Null), Some(Value::Null));
        for _ in 0..40 {
            if tracks.is_none() && artists.is_none() {
                break;
            }
            let vars = json!({ "withTracks": tracks.is_some(), "withArtists": artists.is_some(), "tracksAfter": tracks, "artistsAfter": artists });
            let reply = self.pipe_reply("Refused", REFUSED, vars, None).await?;
            // Un titre dont l'album n'existe plus ajoute une erreur à une réponse complète : la liste est quand même lue.
            let list = |key: &str| reply.pointer(&format!("/data/me/bannedFromRecommendation/{key}")).filter(|l| !l.is_null());
            if (tracks.is_some() && list("tracks").is_none()) || (artists.is_some() && list("artists").is_none()) {
                pipe_data(&reply)?;
            }
            tracks = tracks.and(list("tracks")).and_then(|l| { out.tracks.extend(refused_page(l)); next_page(l) });
            artists = artists.and(list("artists")).and_then(|l| { out.artists.extend(refused_page(l)); next_page(l) });
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refused_tracks_and_artists_are_read() {
        let tracks = json!({ "edges": [
            { "node": { "id": "11", "title": "Titre A", "contributors": { "edges": [{ "node": { "name": "Un" } }, { "node": {} }, { "node": { "name": "Deux" } }] }, "album": { "cover": { "md5": "abc" } } } },
            { "node": { "id": "12", "title": "Sans album", "contributors": { "edges": [] }, "album": null } },
            { "node": { "id": "13", "title": "" } },
            { "node": null }
        ], "pageInfo": { "hasNextPage": true, "endCursor": "p2" } });
        let t = refused_page(&tracks);
        assert_eq!(t.iter().map(|x| x.id).collect::<Vec<_>>(), [11, 12]);
        assert!(t[0].subtitle == "Un, Deux" && t[0].picture.is_some() && t[1].picture.is_none());
        assert_eq!(next_page(&tracks), Some(json!("p2")));

        let artists = json!({ "edges": [{ "node": { "id": "7", "name": "Trois", "picture": { "md5": "def" } } }], "pageInfo": { "hasNextPage": false, "endCursor": "fin" } });
        let a = refused_page(&artists);
        assert!(a.len() == 1 && a[0].id == 7 && a[0].title == "Trois" && a[0].picture.as_deref().is_some_and(|p| p.contains("/artist/def/")));
        assert_eq!(next_page(&artists), None);
        assert!(refused_page(&Value::Null).is_empty() && next_page(&Value::Null).is_none());
    }
}
