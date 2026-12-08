use std::ops::Range;

use bytemuck::{Pod, Zeroable};

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
pub(crate) struct Vertex {
    position: [f32; 3],
    color: [f32; 3],
}

pub(crate) struct Geometry {
    pub vertices: Vec<Vertex>,
    pub content: Range<u32>,
    pub reticle: Range<u32>,
}

impl Geometry {
    pub fn new() -> Self {
        let mut vertices = Vec::new();
        plane(&mut vertices);
        cube(&mut vertices);
        let reticle_start = vertices.len() as u32;

        ring(&mut vertices);
        let reticle_end = vertices.len() as u32;
        Self {
            vertices,
            content: 0..reticle_start,
            reticle: reticle_start..reticle_end,
        }
    }
}

fn plane(vertices: &mut Vec<Vertex>) {
    const TILE_COUNT: u32 = 8;
    const HALF_WIDTH: f32 = 0.26;
    let tile = 2.0 * HALF_WIDTH / TILE_COUNT as f32;
    for row in 0..TILE_COUNT {
        for column in 0..TILE_COUNT {
            let x = column as f32 * tile - HALF_WIDTH;
            let z = row as f32 * tile - HALF_WIDTH;
            let color = if (row + column) % 2 == 0 {
                [0.09, 0.19, 0.21]
            } else {
                [0.055, 0.12, 0.14]
            };
            quad(
                vertices,
                [
                    [x, 0.0, z],
                    [x + tile, 0.0, z],
                    [x + tile, 0.0, z + tile],
                    [x, 0.0, z + tile],
                ],
                color,
            );
        }
    }
}

fn cube(vertices: &mut Vec<Vertex>) {
    let x = 0.105;
    let z = 0.105;
    let base = 0.012;
    let top = base + 2.0 * x;
    let a = [-x, base, -z];
    let b = [x, base, -z];
    let c = [x, base, z];
    let d = [-x, base, z];
    let e = [-x, top, -z];
    let f = [x, top, -z];
    let g = [x, top, z];
    let h = [-x, top, z];

    quad(vertices, [e, f, g, h], [1.0, 0.78, 0.36]);
    quad(vertices, [b, c, g, f], [0.85, 0.29, 0.08]);
    quad(vertices, [c, d, h, g], [1.0, 0.48, 0.14]);
    quad(vertices, [d, a, e, h], [0.77, 0.24, 0.065]);
    quad(vertices, [a, b, f, e], [0.92, 0.37, 0.10]);
    quad(vertices, [a, b, c, d], [0.63, 0.17, 0.035]);
}

fn ring(vertices: &mut Vec<Vertex>) {
    const SEGMENTS: u32 = 64;
    let point = |index: u32, radius: f32| {
        let angle = index as f32 * std::f32::consts::TAU / SEGMENTS as f32;
        let (sin, cos) = angle.sin_cos();
        [cos * radius, 0.002, sin * radius]
    };
    for (inner, outer, color) in [
        (0.117, 0.120, [0.035, 0.12, 0.11]),
        (0.120, 0.133, [0.37, 1.0, 0.75]),
        (0.133, 0.136, [0.035, 0.12, 0.11]),
    ] {
        for segment in 0..SEGMENTS {
            quad(
                vertices,
                [
                    point(segment, inner),
                    point(segment, outer),
                    point(segment + 1, outer),
                    point(segment + 1, inner),
                ],
                color,
            );
        }
    }
}

fn quad(vertices: &mut Vec<Vertex>, points: [[f32; 3]; 4], color: [f32; 3]) {
    vertices.extend([0, 1, 2, 0, 2, 3].map(|index| Vertex {
        position: points[index],
        color,
    }));
}
