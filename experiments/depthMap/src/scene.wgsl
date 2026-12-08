struct DepthUniforms {
    norm_depth_from_norm_view: mat4x4f,
    // near meters, far meters, raw-to-meters scale, data available
    params: vec4f,
};

@group(0) @binding(0) var<uniform> depth: DepthUniforms;
@group(0) @binding(1) var raw_depth: texture_2d<f32>;

struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) view_uv: vec2f,
};

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> VertexOutput {
    let positions = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
    let position = positions[index];
    // WebXR normalized view coordinates have their origin at the top left.
    return VertexOutput(vec4f(position, 0.0, 1.0), vec2f(position.x + 1.0, 1.0 - position.y) * 0.5);
}

fn finite(value: f32) -> bool {
    return (bitcast<u32>(value) & 0x7f800000u) != 0x7f800000u;
}

@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4f {
    let invalid = vec4f(0.24, 0.06, 0.20, 1.0);
    if depth.params.w < 0.5 {
        return invalid;
    }
    let transformed = depth.norm_depth_from_norm_view * vec4f(in.view_uv, 0.0, 1.0);
    if !finite(transformed.x) || !finite(transformed.y) || !finite(transformed.w) || abs(transformed.w) < 0.0000001 {
        return invalid;
    }
    let uv = transformed.xy / transformed.w;
    if !finite(uv.x) || !finite(uv.y) || any(uv < vec2f(0.0)) || any(uv >= vec2f(1.0)) {
        return invalid;
    }
    // R32Float is unfilterable on baseline WebGPU devices. Fetch one exact texel.
    let pixel = vec2i(uv * vec2f(textureDimensions(raw_depth)));
    let raw = textureLoad(raw_depth, pixel, 0).r;
    if raw <= 0.0 || !finite(raw) {
        return invalid;
    }
    let meters = raw * depth.params.z;
    let shade = 1.0 - clamp((meters - depth.params.x) / (depth.params.y - depth.params.x), 0.0, 1.0);
    return vec4f(vec3f(shade), 1.0);
}
