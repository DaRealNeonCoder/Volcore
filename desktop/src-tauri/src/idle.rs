//! Idle and foreground-fullscreen detection. Schedules can wait for the owner
//! to be away, and sharing can pause when a fullscreen app (such as a game) is open.

/// Seconds from the last input to `now_ms`, both in GetTickCount milliseconds.
/// The tick count wraps about every 49.7 days, so the difference uses wrapping arithmetic.
pub fn idle_secs_between(now_ms: u32, last_input_ms: u32) -> u64 {
    u64::from(now_ms.wrapping_sub(last_input_ms)) / 1000
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(C)]
pub struct Rect {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

/// True when `window` covers the entire `monitor` rectangle.
pub fn is_rect_covering(window: Rect, monitor: Rect) -> bool {
    let width = monitor.right - monitor.left;
    let height = monitor.bottom - monitor.top;
    width > 0
        && height > 0
        && window.left <= monitor.left
        && window.top <= monitor.top
        && window.right >= monitor.right
        && window.bottom >= monitor.bottom
}

/// Seconds since the last keyboard or mouse input, or None when Windows cannot say.
#[cfg(windows)]
pub fn seconds_since_input() -> Option<u64> {
    #[repr(C)]
    struct LastInputInfo {
        cb_size: u32,
        dw_time: u32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn GetLastInputInfo(plii: *mut LastInputInfo) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetTickCount() -> u32;
    }

    let mut info = LastInputInfo {
        cb_size: std::mem::size_of::<LastInputInfo>() as u32,
        dw_time: 0,
    };
    // SAFETY: `info` is a LASTINPUTINFO with `cb_size` set, which is what the call requires.
    if unsafe { GetLastInputInfo(&mut info) } == 0 {
        return None;
    }
    // SAFETY: GetTickCount takes no arguments and does not fail.
    let now = unsafe { GetTickCount() };
    Some(idle_secs_between(now, info.dw_time))
}

/// Best-effort check for whether another application is running fullscreen in the foreground.
#[cfg(windows)]
pub fn is_fullscreen_app() -> bool {
    use std::ffi::c_void;

    const MONITOR_DEFAULTTONEAREST: u32 = 2;

    #[repr(C)]
    struct MonitorInfo {
        cb_size: u32,
        rc_monitor: Rect,
        rc_work: Rect,
        dw_flags: u32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn GetForegroundWindow() -> *mut c_void;
        fn GetDesktopWindow() -> *mut c_void;
        fn GetShellWindow() -> *mut c_void;
        fn IsWindowVisible(hwnd: *mut c_void) -> i32;
        fn IsIconic(hwnd: *mut c_void) -> i32;
        fn GetWindowRect(hwnd: *mut c_void, rect: *mut Rect) -> i32;
        fn GetWindowThreadProcessId(hwnd: *mut c_void, process_id: *mut u32) -> u32;
        fn MonitorFromWindow(hwnd: *mut c_void, flags: u32) -> *mut c_void;
        fn GetMonitorInfoW(hmonitor: *mut c_void, lpmi: *mut MonitorInfo) -> i32;
    }

    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.is_null() || hwnd == GetDesktopWindow() || hwnd == GetShellWindow() {
            return false;
        }
        if IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 {
            return false;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == 0 || pid == std::process::id() {
            return false;
        }
        let hmon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
        if hmon.is_null() {
            return false;
        }
        let mut win_rect = Rect { left: 0, top: 0, right: 0, bottom: 0 };
        if GetWindowRect(hwnd, &mut win_rect) == 0 {
            return false;
        }
        let mut mon_info = MonitorInfo {
            cb_size: std::mem::size_of::<MonitorInfo>() as u32,
            rc_monitor: Rect { left: 0, top: 0, right: 0, bottom: 0 },
            rc_work: Rect { left: 0, top: 0, right: 0, bottom: 0 },
            dw_flags: 0,
        };
        if GetMonitorInfoW(hmon, &mut mon_info) == 0 {
            return false;
        }
        is_rect_covering(win_rect, mon_info.rc_monitor)
    }
}

#[cfg(target_os = "macos")]
pub fn seconds_since_input() -> Option<u64> {
    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGEventSourceSecondsSinceLastEventType(state_id: i32, event_type: u32) -> f64;
    }
    // Combined session state (0), any input event (u32::MAX).
    let seconds = unsafe { CGEventSourceSecondsSinceLastEventType(0, u32::MAX) };
    (seconds.is_finite() && seconds >= 0.0).then_some(seconds as u64)
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn seconds_since_input() -> Option<u64> {
    None
}

#[cfg(not(windows))]
pub fn is_fullscreen_app() -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_whole_seconds_since_the_last_input() {
        assert_eq!(idle_secs_between(120_000, 0), 120);
        assert_eq!(idle_secs_between(1_000, 400), 0);
    }

    #[test]
    fn survives_the_tick_count_wrapping_around() {
        // The last input came 501 ms before the counter wrapped. Now is 1000 ms after the wrap.
        assert_eq!(idle_secs_between(1_000, u32::MAX - 500), 1);
    }

    #[test]
    fn detects_monitor_covering_window_rectangles() {
        let monitor = Rect { left: 0, top: 0, right: 1920, bottom: 1080 };
        assert!(is_rect_covering(monitor, monitor));
        assert!(is_rect_covering(Rect { left: -8, top: -8, right: 1928, bottom: 1088 }, monitor));
        assert!(!is_rect_covering(Rect { left: 0, top: 0, right: 1920, bottom: 1040 }, monitor));
        assert!(!is_rect_covering(Rect { left: 100, top: 100, right: 800, bottom: 600 }, monitor));
    }
}
