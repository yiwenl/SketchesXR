use std::ops::Range;

use belfast::{
    BelfastResult, BindGroup, Buffer, BufferUsage, Device, OrbitalControl, OrbitalControlOptions,
    PerspectiveCamera,
};
use glam::Mat4;

use crate::geometry::{Geometry, Vertex};
use crate::xr_target::DEPTH_FORMAT;

const MATRIX_SIZE: u64 = size_of::<[f32; 16]>() as u64;
const VERTEX_ATTRIBUTES: [wgpu::VertexAttribute; 2] =
    wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x3];
const MODEL_ATTRIBUTES: [wgpu::VertexAttribute; 4] =
    wgpu::vertex_attr_array![2 => Float32x4, 3 => Float32x4, 4 => Float32x4, 5 => Float32x4];

pub(crate) struct RenderTarget<'a> {
    pub color: &'a wgpu::TextureView,
    pub depth: &'a wgpu::TextureView,
    pub pipeline: &'a wgpu::RenderPipeline,
    pub clear: wgpu::Color,
    pub viewport: [f32; 4],
}

pub(crate) struct Scene {
    pub camera: PerspectiveCamera,
    pub control: OrbitalControl,
    shader: wgpu::ShaderModule,
    layout: wgpu::PipelineLayout,
    camera_buffer: Buffer,
    camera_bind_group: BindGroup,
    vertex_buffer: Buffer,
    models_buffer: Buffer,
    content: Range<u32>,
    reticle: Range<u32>,
}

impl Scene {
    pub fn new(device: &Device) -> BelfastResult<Self> {
        let gpu = device.gpu();
        let geometry = Geometry::new();
        let vertex_buffer = Buffer::from_data(
            device,
            &geometry.vertices,
            wgpu::BufferUsages::VERTEX,
            "Experiment geometry",
        );
        let models_buffer = Buffer::create(
            device,
            2 * MATRIX_SIZE,
            BufferUsage::vertex(),
            "Model matrices",
        );
        let camera_buffer = Buffer::create(
            device,
            MATRIX_SIZE,
            BufferUsage::uniform(),
            "View-projection matrix",
        );
        let camera_layout = gpu.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("Experiment camera layout"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(MATRIX_SIZE),
                },
                count: None,
            }],
        });
        let camera_bind_group = BindGroup::create(
            device,
            &camera_layout,
            &[wgpu::BindGroupEntry {
                binding: 0,
                resource: camera_buffer.gpu().as_entire_binding(),
            }],
            "Experiment camera",
        );
        let layout = gpu.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("Experiment pipeline layout"),
            bind_group_layouts: &[Some(&camera_layout)],
            immediate_size: 0,
        });
        let shader = gpu.create_shader_module(wgpu::include_wgsl!("scene.wgsl"));
        let mut camera = PerspectiveCamera::new(std::f32::consts::FRAC_PI_4, 1.0, 0.01, 100.0);
        let mut control = OrbitalControl::new(OrbitalControlOptions {
            center: [0.0, 0.08, 0.0],
            radius: 1.0,
            min_radius: 0.25,
            max_radius: 8.0,
            ..Default::default()
        })?;
        control.snap_yaw(38.0_f32.to_radians());
        control.snap_pitch(30.0_f32.to_radians());
        control.update(0.0, &mut camera);

        Ok(Self {
            camera,
            control,
            shader,
            layout,
            camera_buffer,
            camera_bind_group,
            vertex_buffer,
            models_buffer,
            content: geometry.content,
            reticle: geometry.reticle,
        })
    }

    pub fn create_pipeline(
        &self,
        device: &Device,
        color_format: wgpu::TextureFormat,
    ) -> wgpu::RenderPipeline {
        device
            .gpu()
            .create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("Experiment render pipeline"),
                layout: Some(&self.layout),
                vertex: wgpu::VertexState {
                    module: &self.shader,
                    entry_point: Some("vs_main"),
                    compilation_options: Default::default(),
                    buffers: &[
                        Some(wgpu::VertexBufferLayout {
                            array_stride: size_of::<Vertex>() as u64,
                            step_mode: wgpu::VertexStepMode::Vertex,
                            attributes: &VERTEX_ATTRIBUTES,
                        }),
                        Some(wgpu::VertexBufferLayout {
                            array_stride: MATRIX_SIZE,
                            step_mode: wgpu::VertexStepMode::Instance,
                            attributes: &MODEL_ATTRIBUTES,
                        }),
                    ],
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
                depth_stencil: Some(wgpu::DepthStencilState {
                    format: DEPTH_FORMAT,
                    depth_write_enabled: Some(true),
                    depth_compare: Some(wgpu::CompareFunction::Less),
                    stencil: wgpu::StencilState::default(),
                    bias: wgpu::DepthBiasState::default(),
                }),
                multisample: wgpu::MultisampleState::default(),
                multiview_mask: None,
                cache: None,
            })
    }

    pub fn render(
        &self,
        device: &Device,
        target: RenderTarget<'_>,
        view_projection: Mat4,
        model: Option<Mat4>,
        hit: Option<Mat4>,
    ) {
        self.camera_buffer
            .write(device, &view_projection.to_cols_array(), 0);
        self.models_buffer.write(
            device,
            &[
                model.unwrap_or(Mat4::IDENTITY).to_cols_array(),
                hit.unwrap_or(Mat4::IDENTITY).to_cols_array(),
            ],
            0,
        );

        let mut encoder = device
            .gpu()
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("Experiment command encoder"),
            });
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("Experiment render pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: target.color,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(target.clear),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: target.depth,
                    depth_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Clear(1.0),
                        store: wgpu::StoreOp::Store,
                    }),
                    stencil_ops: None,
                }),
                ..Default::default()
            });
            let [x, y, width, height] = target.viewport;
            pass.set_viewport(x, y, width, height, 0.0, 1.0);
            pass.set_pipeline(target.pipeline);
            pass.set_bind_group(0, self.camera_bind_group.gpu(), &[]);
            pass.set_vertex_buffer(0, self.vertex_buffer.gpu().slice(..));
            pass.set_vertex_buffer(1, self.models_buffer.gpu().slice(..));
            if model.is_some() {
                pass.draw(self.content.clone(), 0..1);
            }
            if hit.is_some() {
                pass.draw(self.reticle.clone(), 1..2);
            }
        }
        device.queue().submit([encoder.finish()]);
    }
}
