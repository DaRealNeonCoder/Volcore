#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    volcore_host_lib::run();
}
