// 无显示环境下的渲染取证：用 Slint 官方 software_renderer + 最小窗口适配器
// 把同一个 AppWindow 渲染到内存像素缓冲，输出 PPM(P6)，宿主侧转 PNG。
use std::rc::Rc;

use slint::platform::software_renderer::{MinimalSoftwareWindow, RepaintBufferType, Rgb565Pixel};
use slint::platform::{Platform, PlatformError, WindowAdapter};

slint::include_modules!();

struct HeadlessPlatform {
    window: Rc<MinimalSoftwareWindow>,
}

impl Platform for HeadlessPlatform {
    fn create_window_adapter(&self) -> Result<Rc<dyn WindowAdapter>, PlatformError> {
        Ok(self.window.clone())
    }
}

const WIDTH: usize = 1100;
const HEIGHT: usize = 700;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let window = MinimalSoftwareWindow::new(RepaintBufferType::ReusedBuffer);
    slint::platform::set_platform(Box::new(HeadlessPlatform {
        window: window.clone(),
    }))
    .expect("set_platform");

    let ui = AppWindow::new()?;
    ui.show()?;

    window.set_size(slint::PhysicalSize::new(WIDTH as u32, HEIGHT as u32));
    slint::platform::update_timers_and_animations();
    window.request_redraw();
    eprintln!("WINDOW_SIZE={:?}", window.size());

    let mut buffer = vec![Rgb565Pixel::default(); WIDTH * HEIGHT];
    let drawn = window.draw_if_needed(|renderer| {
        renderer.render(&mut buffer, WIDTH);
    });
    if !drawn {
        return Err("没有产生重绘".into());
    }
    let nonzero = buffer.iter().filter(|p| p.0 != 0).count();
    eprintln!("NONZERO_PIXELS={nonzero}/{}", WIDTH * HEIGHT);

    let mut ppm = Vec::with_capacity(WIDTH * HEIGHT * 3 + 32);
    ppm.extend_from_slice(format!("P6\n{WIDTH} {HEIGHT}\n255\n").as_bytes());
    for px in &buffer {
        let v = px.0;
        let r5 = ((v >> 11) & 0x1f) as u8;
        let g6 = ((v >> 5) & 0x3f) as u8;
        let b5 = (v & 0x1f) as u8;
        ppm.extend_from_slice(&[
            (r5 << 3) | (r5 >> 2),
            (g6 << 2) | (g6 >> 4),
            (b5 << 3) | (b5 >> 2),
        ]);
    }
    std::fs::write("/tmp/frame.ppm", ppm)?;
    eprintln!("FRAME_WRITTEN={WIDTH}x{HEIGHT}");
    Ok(())
}
