//! macOS : la fenêtre pochette est prévenue par AppKit quand la souris y entre ou en sort, même quand l'app est en
//! arrière-plan (zone de suivi « toujours active », comme les apps Mac natives). Remplace le relevé du pointeur toutes
//! les 60 ms : plus aucun réveil de l'app pour ça, et une réaction immédiate.

use std::cell::RefCell;
use std::ffi::c_void;

use objc2::rc::Retained;
use objc2::runtime::{AnyObject, NSObject};
use objc2::{define_class, msg_send, AnyThread, DefinedClass, MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{NSEvent, NSTrackingArea, NSTrackingAreaOptions, NSWindow};
use objc2_foundation::NSRect;

pub struct Ivars {
    on_change: Box<dyn Fn(bool)>,
}

define_class!(
    // SAFETY: NSObject n'a pas d'exigence particulière pour ses sous-classes ; `Hover` n'implémente pas `Drop`.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "DeezerLiteCoverHover"]
    #[ivars = Ivars]
    pub struct Hover;

    impl Hover {
        #[unsafe(method(mouseEntered:))]
        fn mouse_entered(&self, _event: &NSEvent) {
            (self.ivars().on_change)(true);
        }

        #[unsafe(method(mouseExited:))]
        fn mouse_exited(&self, _event: &NSEvent) {
            (self.ivars().on_change)(false);
        }
    }
);

thread_local! {
    /// La zone de suivi ne retient pas son destinataire : il est gardé ici (remplacé à la réouverture de la fenêtre).
    static CURRENT: RefCell<Option<Retained<Hover>>> = const { RefCell::new(None) };
}

/// Installe le suivi sur la fenêtre pochette. À appeler sur le fil principal, avec la `NSWindow` donnée par Tauri.
/// `false` si ce n'était pas possible (la page voit alors la souris seulement au premier plan, comme avant le relevé).
pub fn install(ns_window: *mut c_void, on_change: impl Fn(bool) + 'static) -> bool {
    let Some(mtm) = MainThreadMarker::new() else { return false };
    // SAFETY: pointeur vers la NSWindow vivante de la fenêtre pochette (Tauri), utilisé sur le fil principal.
    let Some(window) = (unsafe { ns_window.cast::<NSWindow>().as_ref() }) else { return false };
    let Some(view) = window.contentView() else { return false };
    let hover = Hover::alloc(mtm).set_ivars(Ivars { on_change: Box::new(on_change) });
    // SAFETY: `init` de NSObject sur un objet tout juste alloué.
    let hover: Retained<Hover> = unsafe { msg_send![super(hover), init] };
    let owner: &AnyObject = &hover;
    let options = NSTrackingAreaOptions::MouseEnteredAndExited | NSTrackingAreaOptions::ActiveAlways | NSTrackingAreaOptions::InVisibleRect;
    // SAFETY: le destinataire répond à `mouseEntered:` et `mouseExited:`, et reste vivant (`CURRENT`).
    let area = unsafe { NSTrackingArea::initWithRect_options_owner_userInfo(NSTrackingArea::alloc(), NSRect::ZERO, options, Some(owner), None) };
    view.addTrackingArea(&area);
    CURRENT.with(|c| *c.borrow_mut() = Some(hover));
    true
}
