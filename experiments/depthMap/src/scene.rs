use belfast::{BindGroup, Buffer, BufferUsage, Device};

use crate::depth_data::IDENTITY;
use crate::xr_target::DEPTH_FORMAT;

#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
struct DepthUniforms {
    norm_depth_from_norm_view: [f32; 16],
    params: [f32; 4],
}

pub(crate) struct RenderTarget<'a> {
    pub color: &'a wgpu::TextureView,
    pub depth: Option<&'a wgpu::TextureView>,
    pub pipeline: &'a wgpu::RenderPipeline,
    pub viewport: [f32; 4],
}

pub(crate) struct Scene {
    shader: wgpu::ShaderModule,
    pipeline_layout: wgpu::PipelineLayout,
    bind_group_layout: wgpu::BindGroupLayout,
    uniforms_buffer: Buffer,
    bind_group: BindGroup,
    raw_texture: wgpu::Texture,
    upload_values: Vec<f32>,
    uniforms: DepthUniforms,
}

impl Scene {
    pub fn new(device: &Device) -> Self {
        let gpu = device.gpu();
        let uniforms_buffer = Buffer::create(
            device,
            size_of::<DepthUniforms>() as u64,
            BufferUsage::uniform(),
            "Depth map uniforms",
        );
        let bind_group_layout = gpu.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("Depth map bindings"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(size_of::<DepthUniforms>() as u64),
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: false },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
            ],
        });
        let raw_texture = depth_texture(device, 1, 1);
        let bind_group =
            depth_bind_group(device, &bind_group_layout, &uniforms_buffer, &raw_texture);
        let pipeline_layout = gpu.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("Depth map pipeline layout"),
            bind_group_layouts: &[Some(&bind_group_layout)],
            immediate_size: 0,
        });
        let shader = gpu.create_shader_module(wgpu::include_wgsl!("scene.wgsl"));
        let mut scene = Self {
            shader,
            pipeline_layout,
            bind_group_layout,
            uniforms_buffer,
            bind_group,
            raw_texture,
            upload_values: Vec::new(),
            uniforms: DepthUniforms {
                norm_depth_from_norm_view: IDENTITY,
                params: [0.0, 5.0, 1.0, 0.0],
            },
        };
        scene.show_demo(device);
        scene
    }

    pub fn set_depth_data(
        &mut self,
        device: &Device,
        width: u32,
        height: u32,
        values: &[f32],
        transform: [f32; 16],
        scale: f32,
    ) {
        if self.raw_texture.width() != width || self.raw_texture.height() != height {
            self.raw_texture = depth_texture(device, width, height);
            self.bind_group = depth_bind_group(
                device,
                &self.bind_group_layout,
                &self.uniforms_buffer,
                &self.raw_texture,
            );
        }
        // Sanitize on CPU: WGSL does not promise reliable arithmetic with NaNs.
        self.upload_values.clear();
        self.upload_values.extend(values.iter().map(|&raw| {
            if raw > 0.0 && raw.is_finite() && (raw * scale).is_finite() {
                raw
            } else {
                0.0
            }
        }));
        device.queue().write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &self.raw_texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            bytemuck::cast_slice(&self.upload_values),
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(width * 4),
                rows_per_image: Some(height),
            },
            wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
        );
        self.uniforms.norm_depth_from_norm_view = transform;
        self.uniforms.params[2] = scale;
        self.uniforms.params[3] = 1.0;
    }

    pub fn clear_depth(&mut self) {
        self.uniforms.params[3] = 0.0;
    }

    pub fn set_range(&mut self, near: f32, far: f32) {
        self.uniforms.params[0] = near;
        self.uniforms.params[1] = far;
    }

    pub fn show_demo(&mut self, device: &Device) {
        const WIDTH: u32 = 192;
        const HEIGHT: u32 = 128;
        let mut samples = Vec::with_capacity((WIDTH * HEIGHT) as usize);
        for y in 0..HEIGHT {
            for x in 0..WIDTH {
                let u = (x as f32 + 0.5) / WIDTH as f32;
                let v = (y as f32 + 0.5) / HEIGHT as f32;
                let head = ((u - 0.5) / 0.09).powi(2) + ((v - 0.31) / 0.14).powi(2) < 1.0;
                let body = v > 0.44 && v < 0.94 && (u - 0.5).abs() < 0.16 - 0.06 * (v - 0.44);
                let meters = if u < 0.10 && v < 0.16 {
                    0.0
                } else if head || body {
                    0.8 + v * 0.3
                } else {
                    0.15 + u * 4.8
                };
                samples.push(meters);
            }
        }
        self.set_depth_data(device, WIDTH, HEIGHT, &samples, IDENTITY, 1.0);
    }

    pub fn create_pipeline(
        &self,
        device: &Device,
        color_format: wgpu::TextureFormat,
        xr: bool,
    ) -> wgpu::RenderPipeline {
        device
            .gpu()
            .create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("Depth map fullscreen pipeline"),
                layout: Some(&self.pipeline_layout),
                vertex: wgpu::VertexState {
                    module: &self.shader,
                    entry_point: Some("vs_main"),
                    compilation_options: Default::default(),
                    buffers: &[],
                },
                fragment: Some(wgpu::FragmentState {
                    module: &self.shader,
                    entry_point: Some("fs_main"),
                    compilation_options: Default::default(),
                    targets: &[Some(wgpu::ColorTargetState {
                        format: color_format,
                        blend: None,
                        write_mask: wgpu::ColorWrites::ALL,
                    })],
                }),
                primitive: wgpu::PrimitiveState::default(),
                depth_stencil: xr.then_some(wgpu::DepthStencilState {
                    format: DEPTH_FORMAT,
                    depth_write_enabled: Some(false),
                    depth_compare: Some(wgpu::CompareFunction::Always),
                    stencil: wgpu::StencilState::default(),
                    bias: wgpu::DepthBiasState::default(),
                }),
                multisample: wgpu::MultisampleState::default(),
                multiview_mask: None,
                cache: None,
            })
    }

    pub fn render(&self, device: &Device, target: RenderTarget<'_>) {
        self.uniforms_buffer.write(device, &[self.uniforms], 0);
        let mut encoder = device
            .gpu()
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("Depth map encoder"),
            });
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("Depth map render pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: target.color,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        // Preserve other views if the browser shares an array layer.
                        // The fullscreen triangle replaces every pixel in this viewport.
                        load: wgpu::LoadOp::Load,
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: target.depth.map(|view| {
                    wgpu::RenderPassDepthStencilAttachment {
                        view,
                        depth_ops: Some(wgpu::Operations {
                            load: wgpu::LoadOp::Clear(1.0),
                            store: wgpu::StoreOp::Store,
                        }),
                        stencil_ops: None,
                    }
                }),
                ..Default::default()
            });
            let [x, y, width, height] = target.viewport;
            pass.set_viewport(x, y, width, height, 0.0, 1.0);
            pass.set_pipeline(target.pipeline);
            pass.set_bind_group(0, self.bind_group.gpu(), &[]);
            pass.draw(0..3, 0..1);
        }
        device.queue().submit([encoder.finish()]);
    }
}

fn depth_texture(device: &Device, width: u32, height: u32) -> wgpu::Texture {
    device.gpu().create_texture(&wgpu::TextureDescriptor {
        label: Some("Owned environment depth R32Float"),
        size: wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::R32Float,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    })
}

fn depth_bind_group(
    device: &Device,
    layout: &wgpu::BindGroupLayout,
    uniforms: &Buffer,
    texture: &wgpu::Texture,
) -> BindGroup {
    BindGroup::create(
        device,
        layout,
        &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: uniforms.gpu().as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: wgpu::BindingResource::TextureView(
                    &texture.create_view(&Default::default()),
                ),
            },
        ],
        "Depth map bind group",
    )
}
