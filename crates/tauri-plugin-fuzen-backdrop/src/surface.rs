//! Windows keeps a GDI picture of a window under its web view, and WebView2's own windows fill theirs with white. Windows
//! draws that white over Mica or Acrylic, which washes the effect out. Black pixels there count as see-through.

use windows::Win32::Foundation::{HWND, LPARAM, RECT};
use windows::Win32::Graphics::Gdi::{BLACKNESS, GetDC, GetWindowDC, HDC, PatBlt, ReleaseDC};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumChildWindows, GCLP_HBRBACKGROUND, GetClientRect, GetWindowRect, SetClassLongPtrW,
};
use windows::core::BOOL;

/// Makes the picture under the web view see-through, and keeps WebView2 from filling it again. Resizing, showing or
/// restoring the window can bring some of the white back, so it is called again then.
pub fn clear(window: HWND) {
    let mut bounds = RECT::default();
    // SAFETY: the window belongs to this app and `bounds` is valid. Each device context is released where it's taken.
    unsafe {
        if GetWindowRect(window, &raw mut bounds).is_ok() {
            blacken(window, GetWindowDC(Some(window)), bounds);
        }
        clear_client(window);
        let _ = EnumChildWindows(Some(window), Some(clear_child), LPARAM(0));
    }
}

unsafe extern "system" fn clear_child(child: HWND, _: LPARAM) -> BOOL {
    // SAFETY: Windows passes a live child window. Without a brush, its class no longer erases to white.
    unsafe {
        SetClassLongPtrW(child, GCLP_HBRBACKGROUND, 0);
        clear_client(child);
    }
    true.into()
}

unsafe fn clear_client(window: HWND) {
    let mut client = RECT::default();
    // SAFETY: as in `clear`.
    unsafe {
        if GetClientRect(window, &raw mut client).is_ok() {
            blacken(window, GetDC(Some(window)), client);
        }
    }
}

unsafe fn blacken(window: HWND, context: HDC, area: RECT) {
    if context.is_invalid() {
        return;
    }
    // SAFETY: `context` was just taken for `window`, and isn't used after its release.
    unsafe {
        let _ = PatBlt(
            context,
            0,
            0,
            area.right - area.left,
            area.bottom - area.top,
            BLACKNESS,
        );
        ReleaseDC(Some(window), context);
    }
}
