#[cfg(any(test, target_arch = "wasm32"))]
mod placement;
#[cfg(any(test, target_arch = "wasm32"))]
mod xr_target;

#[cfg(target_arch = "wasm32")]
mod browser;
#[cfg(target_arch = "wasm32")]
mod geometry;
#[cfg(target_arch = "wasm32")]
mod scene;

#[cfg(target_arch = "wasm32")]
pub use browser::ExperimentApp;
