#[cfg(any(test, target_arch = "wasm32"))]
mod depth_data;
#[cfg(any(test, target_arch = "wasm32"))]
mod xr_target;

#[cfg(target_arch = "wasm32")]
mod browser;
#[cfg(target_arch = "wasm32")]
mod scene;

#[cfg(target_arch = "wasm32")]
pub use browser::ExperimentApp;
