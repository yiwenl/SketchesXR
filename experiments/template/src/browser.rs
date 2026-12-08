use std::sync::{Arc, Mutex};

use belfast::{Device, OrbitalPointerButton};
use glam::Mat4;
use wasm_bindgen::{prelude::*, JsCast};
use wgpu::webgpu::{GpuDevice, GpuTexture};

use crate::placement::{view_projection, Placement};
use crate::scene::{RenderTarget, Scene};
use crate::xr_target::{XrTarget, DEPTH_FORMAT};

const PREVIEW_BACKGROUND: wgpu::Color = wgpu::Color {
    r: 0.012,
    g: 0.021,
    b: 0.029,
    a: 1.0,
};

struct XrPipeline {
    color_format: wgpu::TextureFormat,
    pipeline: wgpu::RenderPipeline,
}

#[wasm_bindgen]
pub struct ExperimentApp {
    scene: Scene,
    placement: Placement,
    preview_pipeline: wgpu::RenderPipeline,
    xr: Option<XrPipeline>,
    preview_depth: Option<wgpu::TextureView>,
    surface: wgpu::Surface<'static>,
    instance: wgpu::Instance,
    device: Device,
    canvas: web_sys::HtmlCanvasElement,
    config: wgpu::SurfaceConfiguration,
    last_frame_ms: Option<f64>,
    gpu_error: Arc<Mutex<Option<String>>>,
}

#[wasm_bindgen]
impl ExperimentApp {
    pub async fn create(canvas: web_sys::HtmlCanvasElement) -> Result<ExperimentApp, JsValue> {
        let mut descriptor = wgpu::InstanceDescriptor::new_without_display_handle();
        descriptor.backends = wgpu::Backends::BROWSER_WEBGPU;
        let instance = wgpu::Instance::new(descriptor);
        let surface = instance
            .create_surface(wgpu::SurfaceTarget::Canvas(canvas.clone()))
            .map_err(js_error)?;
        let adapter = instance
            .request_adapter(&wgpu::RequestAdapterOptions {
                compatible_surface: Some(&surface),
                power_preference: wgpu::PowerPreference::HighPerformance,
                ..Default::default()
            })
            .await
            .map_err(js_error)?;
        let (gpu, queue) = adapter
            .request_device(&wgpu::DeviceDescriptor {
                label: Some("Belfast XR template"),
                required_limits: wgpu::Limits::downlevel_defaults()
                    .using_resolution(adapter.limits()),
                ..Default::default()
            })
            .await
            .map_err(js_error)?;

        let gpu_error = Arc::new(Mutex::new(None));
        let pending = Arc::clone(&gpu_error);
        gpu.on_uncaptured_error(Arc::new(move |error| {
            *pending.lock().unwrap() = Some(error.to_string());
        }));
        let pending = Arc::clone(&gpu_error);
        gpu.set_device_lost_callback(move |reason, message| {
            *pending.lock().unwrap() = Some(format!("WebGPU device lost ({reason:?}): {message}"));
        });

        let capabilities = surface.get_capabilities(&adapter);
        if capabilities.formats.is_empty() && capabilities.format_capabilities.is_empty() {
            return Err(js_error("Canvas has no supported WebGPU surface format"));
        }
        let color = belfast::pick_surface_color(&capabilities, false);
        let alpha_mode = capabilities
            .alpha_modes
            .first()
            .copied()
            .ok_or_else(|| js_error("Canvas has no supported alpha mode"))?;
        let config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format: color.format,
            color_space: color.color_space,
            width: 1,
            height: 1,
            present_mode: wgpu::PresentMode::Fifo,
            desired_maximum_frame_latency: 2,
            alpha_mode,
            view_formats: vec![],
        };
        let device = Device::from_wgpu(gpu, queue, color.format, Some(color.hdr));
        let scene = Scene::new(&device).map_err(js_error)?;
        let preview_pipeline = scene.create_pipeline(&device, config.format);
        Ok(Self {
            scene,
            placement: Placement::default(),
            preview_pipeline,
            xr: None,
            preview_depth: None,
            surface,
            instance,
            device,
            canvas,
            config,
            last_frame_ms: None,
            gpu_error,
        })
    }

    #[wasm_bindgen(js_name = gpuDevice)]
    pub fn gpu_device(&self) -> Result<GpuDevice, JsValue> {
        self.device
            .gpu()
            .as_webgpu()
            .cloned()
            .ok_or_else(|| js_error("XR requires a browser WebGPU device"))
    }

    /// Dimensions are in CSS pixels. Apply DPR only to the canvas and depth texture.
    pub fn resize(&mut self, width: u32, height: u32, dpr: f64) -> Result<(), JsValue> {
        if width == 0 || height == 0 {
            self.preview_depth = None;
            return Ok(());
        }
        if !dpr.is_finite() || dpr <= 0.0 {
            return Err(js_error("Device pixel ratio must be positive and finite"));
        }

        let limit = f64::from(self.device.gpu().limits().max_texture_dimension_2d);
        let scale = dpr.min(limit / f64::from(width.max(height)));
        let width = (f64::from(width) * scale).round().max(1.0) as u32;
        let height = (f64::from(height) * scale).round().max(1.0) as u32;
        if self.preview_depth.is_some()
            && self.config.width == width
            && self.config.height == height
        {
            return Ok(());
        }

        let aspect = width as f32 / height as f32;
        let half_fov = (std::f32::consts::FRAC_PI_8.tan() / aspect.min(1.0)).atan();
        self.scene
            .camera
            .set_aspect(aspect)
            .and_then(|camera| camera.set_fovy_radians((2.0 * half_fov).min(2.0)))
            .map_err(js_error)?;
        self.config.width = width;
        self.config.height = height;
        self.canvas.set_width(width);
        self.canvas.set_height(height);
        self.surface.configure(self.device.gpu(), &self.config);
        self.preview_depth = Some(preview_depth(&self.device, width, height));
        Ok(())
    }

    pub fn frame(&mut self, timestamp_ms: f64) -> Result<(), JsValue> {
        if self.xr.is_some() {
            return Ok(());
        }
        if !timestamp_ms.is_finite() || timestamp_ms < 0.0 {
            return Err(js_error(
                "Frame timestamp must be finite, non-negative milliseconds",
            ));
        }
        self.check_gpu_error()?;
        let Some(depth) = self.preview_depth.as_ref() else {
            return Ok(());
        };

        let previous = self.last_frame_ms.unwrap_or(timestamp_ms);
        let delta_seconds = ((timestamp_ms - previous) * 0.001).clamp(0.0, 0.1) as f32;
        self.last_frame_ms = Some(timestamp_ms.max(previous));
        self.scene
            .control
            .update(delta_seconds, &mut self.scene.camera);
        let (frame, reconfigure) = match self.surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(frame) => (frame, false),
            wgpu::CurrentSurfaceTexture::Suboptimal(frame) => (frame, true),
            wgpu::CurrentSurfaceTexture::Timeout | wgpu::CurrentSurfaceTexture::Occluded => {
                return Ok(());
            }
            wgpu::CurrentSurfaceTexture::Outdated => {
                self.surface.configure(self.device.gpu(), &self.config);
                return Ok(());
            }
            wgpu::CurrentSurfaceTexture::Lost => {
                self.surface = self
                    .instance
                    .create_surface(wgpu::SurfaceTarget::Canvas(self.canvas.clone()))
                    .map_err(js_error)?;
                self.surface.configure(self.device.gpu(), &self.config);
                return Ok(());
            }
            wgpu::CurrentSurfaceTexture::Validation => {
                return Err(js_error("WebGPU surface validation failed"));
            }
        };
        let color = frame.texture.create_view(&Default::default());
        self.scene.render(
            &self.device,
            RenderTarget {
                color: &color,
                depth,
                pipeline: &self.preview_pipeline,
                clear: PREVIEW_BACKGROUND,
                viewport: [
                    0.0,
                    0.0,
                    self.config.width as f32,
                    self.config.height as f32,
                ],
            },
            Mat4::from_cols_array(&self.scene.camera.view_projection_matrix()),
            Some(Mat4::IDENTITY),
            None,
        );
        self.device.queue().present(frame);
        if reconfigure {
            self.surface.configure(self.device.gpu(), &self.config);
        }
        Ok(())
    }

    #[wasm_bindgen(js_name = pointerDown)]
    pub fn pointer_down(&mut self, x: f32, y: f32, button: u16, pan: bool) {
        let button = match button {
            0 => OrbitalPointerButton::Primary,
            1 => OrbitalPointerButton::Middle,
            _ => return,
        };
        self.scene.control.pointer_down([x, y], button, pan);
    }

    #[wasm_bindgen(js_name = pointerMove)]
    pub fn pointer_move(&mut self, x: f32, y: f32, width: f32, height: f32) {
        self.scene.control.pointer_move([x, y], [width, height]);
    }

    #[wasm_bindgen(js_name = pointerUp)]
    pub fn pointer_up(&mut self) {
        self.scene.control.pointer_up(OrbitalPointerButton::Primary);
        self.scene.control.pointer_up(OrbitalPointerButton::Middle);
    }

    pub fn scroll(&mut self, delta: f32) {
        self.scene.control.scroll(delta);
    }

    #[wasm_bindgen(js_name = setXR)]
    pub fn set_xr(&mut self, active: bool, color_format: &str) -> Result<(), JsValue> {
        self.xr = if active {
            let color_format = xr_color_format(color_format).map_err(js_error)?;
            Some(XrPipeline {
                color_format,
                pipeline: self.scene.create_pipeline(&self.device, color_format),
            })
        } else {
            None
        };
        self.placement.reset();
        self.scene.control.set_enabled(!active);
        self.last_frame_ms = None;
        Ok(())
    }

    #[wasm_bindgen(js_name = setHitPose)]
    pub fn set_hit_pose(&mut self, matrix: &[f32]) -> Result<(), JsValue> {
        self.placement.set_hit_pose(matrix).map_err(js_error)
    }

    pub fn place(&mut self) -> bool {
        self.xr.is_some() && self.placement.place()
    }

    #[wasm_bindgen(js_name = setScale)]
    pub fn set_scale(&mut self, value: f64) {
        self.placement.set_scale(value);
    }

    #[wasm_bindgen(js_name = resetPlacement)]
    pub fn reset_placement(&mut self) {
        self.placement.reset();
    }

    #[wasm_bindgen(js_name = renderXRView)]
    pub fn render_xr_view(
        &self,
        color_texture: GpuTexture,
        depth_texture: GpuTexture,
        array_layer: u32,
        viewport: &[f32],
        projection: &[f32],
        view: &[f32],
    ) -> Result<(), JsValue> {
        self.check_gpu_error()?;
        let xr = self
            .xr
            .as_ref()
            .ok_or_else(|| js_error("Cannot render an XR view outside an XR session"))?;
        let view_projection = view_projection(projection, view).map_err(js_error)?;
        let color_desc = texture_descriptor(&color_texture)?;
        let depth_desc = texture_descriptor(&depth_texture)?;
        let target = XrTarget::validate(
            &color_desc,
            &depth_desc,
            xr.color_format,
            array_layer,
            viewport,
        )
        .map_err(js_error)?;

        // XRGPUBinding supplies both textures from gpuDevice() and owns their lifetime.
        // Submit while the browser's XR frame is still active, then drop the local handles.
        let gpu = self.device.gpu();
        let color = gpu.create_texture_from_webgpu_handle(color_texture, &color_desc, None);
        let depth = gpu.create_texture_from_webgpu_handle(depth_texture, &depth_desc, None);
        let view_desc = target.view_descriptor();
        let color_view = color.create_view(&view_desc);
        let depth_view = depth.create_view(&view_desc);
        self.scene.render(
            &self.device,
            RenderTarget {
                color: &color_view,
                depth: &depth_view,
                pipeline: &xr.pipeline,
                clear: wgpu::Color::TRANSPARENT,
                viewport: target.viewport,
            },
            view_projection,
            self.placement.model(),
            self.placement.hit_pose(),
        );
        Ok(())
    }
}

impl ExperimentApp {
    fn check_gpu_error(&self) -> Result<(), JsValue> {
        if let Some(error) = self.gpu_error.lock().unwrap().take() {
            return Err(js_error(error));
        }
        Ok(())
    }
}

fn js_error(error: impl std::fmt::Display) -> JsValue {
    js_sys::Error::new(&error.to_string()).into()
}

fn xr_color_format(format: &str) -> Result<wgpu::TextureFormat, &'static str> {
    match format {
        "rgba8unorm" => Ok(wgpu::TextureFormat::Rgba8Unorm),
        "bgra8unorm" => Ok(wgpu::TextureFormat::Bgra8Unorm),
        "rgba16float" => Ok(wgpu::TextureFormat::Rgba16Float),
        _ => Err("Unsupported XR projection layer color format"),
    }
}

fn texture_descriptor(texture: &GpuTexture) -> Result<wgpu::TextureDescriptor<'static>, JsValue> {
    if !texture.is_instance_of::<GpuTexture>() || JsValue::from(texture.dimension()) != "2d" {
        return Err(js_error("Expected a 2D XR GPUTexture"));
    }
    let format = JsValue::from(texture.format())
        .as_string()
        .ok_or_else(|| js_error("XR GPUTexture has no format"))?;
    let format = match format.as_str() {
        "depth24plus" => DEPTH_FORMAT,
        format => xr_color_format(format).map_err(js_error)?,
    };
    Ok(wgpu::TextureDescriptor {
        label: None,
        size: wgpu::Extent3d {
            width: texture.width(),
            height: texture.height(),
            depth_or_array_layers: texture.depth_or_array_layers(),
        },
        mip_level_count: texture.mip_level_count(),
        sample_count: texture.sample_count(),
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::from_bits_retain(texture.usage()),
        view_formats: &[],
    })
}

fn preview_depth(device: &Device, width: u32, height: u32) -> wgpu::TextureView {
    device
        .gpu()
        .create_texture(&wgpu::TextureDescriptor {
            label: Some("Preview depth"),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: DEPTH_FORMAT,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
        })
        .create_view(&Default::default())
}
