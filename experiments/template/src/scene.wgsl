@group(0) @binding(0) var<uniform> view_projection : mat4x4f;

struct VertexOutput {
    @builtin(position) position : vec4f,
    @location(0) color : vec3f,
};

@vertex
fn vs_main(
    @location(0) position : vec3f,
    @location(1) color : vec3f,
    @location(2) model_x : vec4f,
    @location(3) model_y : vec4f,
    @location(4) model_z : vec4f,
    @location(5) model_w : vec4f,
) -> VertexOutput {
    let model = mat4x4f(model_x, model_y, model_z, model_w);
    return VertexOutput(view_projection * model * vec4f(position, 1.0), color);
}

@fragment
fn fs_main(in : VertexOutput) -> @location(0) vec4f {
    return vec4f(in.color, 1.0);
}
