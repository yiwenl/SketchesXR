pub(crate) const DEPTH_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Depth24Plus;

pub(crate) struct XrTarget {
    pub viewport: [f32; 4],
    array_layer: u32,
}

impl XrTarget {
    pub fn validate(
        color: &wgpu::TextureDescriptor<'_>,
        depth: &wgpu::TextureDescriptor<'_>,
        expected_color_format: wgpu::TextureFormat,
        array_layer: u32,
        viewport: &[f32],
    ) -> Result<Self, &'static str> {
        if color.format != expected_color_format || depth.format != DEPTH_FORMAT {
            return Err("XR attachment formats do not match the projection layer");
        }
        for desc in [color, depth] {
            if desc.dimension != wgpu::TextureDimension::D2
                || desc.mip_level_count == 0
                || desc.sample_count != 1
                || array_layer >= desc.size.depth_or_array_layers
                || !desc.usage.contains(wgpu::TextureUsages::RENDER_ATTACHMENT)
                || desc
                    .usage
                    .contains(wgpu::TextureUsages::TRANSIENT_ATTACHMENT)
            {
                return Err(
                    "XR attachments must support single-sample rendering to the requested 2D layer",
                );
            }
        }
        if color.size.width != depth.size.width || color.size.height != depth.size.height {
            return Err("XR color and depth attachment dimensions must match");
        }

        let viewport: [f32; 4] = viewport
            .try_into()
            .map_err(|_| "Expected XR viewport as [x, y, width, height]")?;
        let [x, y, width, height] = viewport;
        if !viewport.iter().all(|coordinate| coordinate.is_finite())
            || x < 0.0
            || y < 0.0
            || width <= 0.0
            || height <= 0.0
            || f64::from(x) + f64::from(width) > f64::from(color.size.width)
            || f64::from(y) + f64::from(height) > f64::from(color.size.height)
        {
            return Err("XR viewport must fit inside the projection textures");
        }
        Ok(Self {
            viewport,
            array_layer,
        })
    }

    pub fn view_descriptor(&self) -> wgpu::TextureViewDescriptor<'static> {
        wgpu::TextureViewDescriptor {
            dimension: Some(wgpu::TextureViewDimension::D2),
            base_array_layer: self.array_layer,
            array_layer_count: Some(1),
            mip_level_count: Some(1),
            ..Default::default()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn texture(format: wgpu::TextureFormat) -> wgpu::TextureDescriptor<'static> {
        wgpu::TextureDescriptor {
            label: None,
            size: wgpu::Extent3d {
                width: 1080,
                height: 1920,
                depth_or_array_layers: 2,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
        }
    }

    #[test]
    fn selects_only_the_requested_layer_for_both_attachments() {
        let color = texture(wgpu::TextureFormat::Bgra8Unorm);
        let depth = texture(wgpu::TextureFormat::Depth24Plus);
        let valid = XrTarget::validate(
            &color,
            &depth,
            wgpu::TextureFormat::Bgra8Unorm,
            1,
            &[10.0, 20.0, 1000.0, 1800.0],
        )
        .unwrap();

        let view = valid.view_descriptor();
        assert_eq!(view.dimension, Some(wgpu::TextureViewDimension::D2));
        assert_eq!(view.base_array_layer, 1);
        assert_eq!(view.array_layer_count, Some(1));
        assert_eq!(view.base_mip_level, 0);
        assert_eq!(view.mip_level_count, Some(1));
        assert_eq!(valid.viewport, [10.0, 20.0, 1000.0, 1800.0]);
    }

    #[test]
    fn rejects_bad_color_and_depth_attachment_metadata() {
        let color = texture(wgpu::TextureFormat::Rgba16Float);
        let depth = texture(wgpu::TextureFormat::Depth24Plus);
        let cases = [
            (
                wgpu::TextureDescriptor {
                    format: wgpu::TextureFormat::Rgba8Unorm,
                    ..color.clone()
                },
                depth.clone(),
                0,
            ),
            (
                color.clone(),
                wgpu::TextureDescriptor {
                    format: wgpu::TextureFormat::Depth32Float,
                    ..depth.clone()
                },
                0,
            ),
            (
                wgpu::TextureDescriptor {
                    usage: wgpu::TextureUsages::COPY_SRC,
                    ..color.clone()
                },
                depth.clone(),
                0,
            ),
            (
                color.clone(),
                wgpu::TextureDescriptor {
                    sample_count: 4,
                    ..depth.clone()
                },
                0,
            ),
            (
                wgpu::TextureDescriptor {
                    dimension: wgpu::TextureDimension::D3,
                    ..color.clone()
                },
                depth.clone(),
                0,
            ),
            (
                color.clone(),
                wgpu::TextureDescriptor {
                    mip_level_count: 0,
                    ..depth.clone()
                },
                0,
            ),
            (
                color.clone(),
                wgpu::TextureDescriptor {
                    size: wgpu::Extent3d {
                        height: 1900,
                        ..depth.size
                    },
                    ..depth.clone()
                },
                0,
            ),
            (
                color.clone(),
                wgpu::TextureDescriptor {
                    size: wgpu::Extent3d {
                        depth_or_array_layers: 1,
                        ..depth.size
                    },
                    ..depth.clone()
                },
                1,
            ),
            (color, depth, 2),
        ];

        for (color, depth, layer) in cases {
            assert!(XrTarget::validate(
                &color,
                &depth,
                wgpu::TextureFormat::Rgba16Float,
                layer,
                &[0.0, 0.0, 1080.0, 1900.0],
            )
            .is_err());
        }
    }

    #[test]
    fn rejects_malformed_and_out_of_bounds_viewports() {
        let color = texture(wgpu::TextureFormat::Rgba8Unorm);
        let depth = texture(wgpu::TextureFormat::Depth24Plus);

        let invalid: &[&[f32]] = &[
            &[0.0, 0.0, 1080.0],
            &[f32::NAN, 0.0, 1080.0, 1920.0],
            &[-1.0, 0.0, 1080.0, 1920.0],
            &[0.0, 0.0, 0.0, 1920.0],
            &[1.0, 0.0, 1080.0, 1920.0],
            &[0.0, 1.0, 1080.0, 1920.0],
        ];
        for viewport in invalid {
            assert!(XrTarget::validate(&color, &depth, color.format, 0, viewport).is_err());
        }
    }
}
