slint::include_modules!();

fn main() -> Result<(), slint::PlatformError> {
    let ui = AppWindow::new()?;
    let t0 = std::time::Instant::now();
    ui.show()?;
    // 首帧窗口映射完成的时间（含 .slint 编译期产物实例化 + 后端初始化）。
    eprintln!("SHOW_MS={}", t0.elapsed().as_millis());
    slint::run_event_loop()
}
