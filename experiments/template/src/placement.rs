use glam::{Mat4, Vec3};

const MIN_SCALE: f64 = 0.1;
const MAX_SCALE: f64 = 5.0;

pub(crate) struct Placement {
    hit: Option<Mat4>,
    placed: Option<Mat4>,
    scale: f32,
}

impl Default for Placement {
    fn default() -> Self {
        Self {
            hit: None,
            placed: None,
            scale: 1.0,
        }
    }
}

impl Placement {
    pub fn set_hit_pose(&mut self, values: &[f32]) -> Result<(), &'static str> {
        self.hit = None;
        if !values.is_empty() {
            self.hit = Some(matrix(values)?);
        }
        Ok(())
    }

    pub fn hit_pose(&self) -> Option<Mat4> {
        self.hit
    }

    pub fn place(&mut self) -> bool {
        let Some(hit) = self.hit else {
            return false;
        };
        self.placed = Some(hit);
        true
    }

    pub fn model(&self) -> Option<Mat4> {
        let model = self.placed? * Mat4::from_scale(Vec3::splat(self.scale));
        model.is_finite().then_some(model)
    }

    pub fn set_scale(&mut self, scale: f64) {
        if scale.is_finite() {
            self.scale = scale.clamp(MIN_SCALE, MAX_SCALE) as f32;
        }
    }

    pub fn reset(&mut self) {
        *self = Self::default();
    }
}

pub(crate) fn view_projection(projection: &[f32], view: &[f32]) -> Result<Mat4, &'static str> {
    let combined = matrix(projection)? * matrix(view)?;
    if !combined.is_finite() {
        return Err("WebXR view-projection matrix must be finite");
    }
    Ok(combined)
}

fn matrix(values: &[f32]) -> Result<Mat4, &'static str> {
    let columns: &[f32; 16] = values
        .try_into()
        .map_err(|_| "Expected 16 column-major matrix entries")?;
    let matrix = Mat4::from_cols_array(columns);
    if !matrix.is_finite() {
        return Err("Matrix entries must be finite");
    }
    Ok(matrix)
}

#[cfg(test)]
mod tests {
    use super::*;
    use glam::Vec3;

    #[test]
    fn select_captures_current_pose_and_tracking_loss_hides_only_reticle() {
        let mut placement = Placement::default();
        assert!(!placement.place());

        let first = Mat4::from_translation(Vec3::new(1.0, -0.5, -2.0));
        placement.set_hit_pose(&first.to_cols_array()).unwrap();
        assert_eq!(placement.hit_pose(), Some(first));
        assert!(placement.place());

        let next = Mat4::from_translation(Vec3::new(1.0, -0.5, -4.0));
        placement.set_hit_pose(&next.to_cols_array()).unwrap();
        assert_eq!(placement.hit_pose(), Some(next));
        assert_eq!(placement.model(), Some(first));

        placement.set_hit_pose(&[]).unwrap();
        assert_eq!(placement.hit_pose(), None);
        assert!(!placement.place());
        assert_eq!(placement.model(), Some(first));
    }

    #[test]
    fn applies_scale_in_hit_local_space_and_clamps_its_range() {
        let mut placement = Placement::default();
        // Local +Y points along world -X after the hit pose rotates 90° around Z.
        let hit = [
            0.0, 1.0, 0.0, 0.0, -1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 2.0, 3.0, 4.0, 1.0,
        ];
        placement.set_hit_pose(&hit).unwrap();
        assert!(placement.place());

        placement.set_scale(1e100);
        let model = placement.model().unwrap();
        assert_eq!(model.transform_point3(Vec3::ZERO), Vec3::new(2.0, 3.0, 4.0));
        assert_eq!(model.transform_point3(Vec3::Y), Vec3::new(-3.0, 3.0, 4.0));

        placement.set_scale(-1.0);
        placement.set_scale(f64::NAN);
        placement.set_scale(f64::INFINITY);
        assert_eq!(placement.model().unwrap().y_axis.x, -0.1);
    }

    #[test]
    fn reset_discards_the_old_hit_and_transform_and_restores_unit_scale() {
        let mut placement = Placement::default();
        let hit = Mat4::from_translation(Vec3::Z);
        placement.set_hit_pose(&hit.to_cols_array()).unwrap();
        assert!(placement.place());
        placement.set_scale(3.0);

        placement.reset();
        assert_eq!(placement.model(), None);
        assert_eq!(placement.hit_pose(), None);
        assert!(!placement.place());

        placement.set_hit_pose(&hit.to_cols_array()).unwrap();
        assert!(placement.place());
        assert_eq!(placement.model(), Some(hit));
    }

    #[test]
    fn malformed_hit_clears_the_reticle_and_cannot_be_placed() {
        let mut placement = Placement::default();
        let hit = Mat4::IDENTITY.to_cols_array();

        for invalid in [&hit[..15], &[f32::NAN; 16], &[f32::INFINITY; 16]] {
            placement.set_hit_pose(&hit).unwrap();
            assert!(placement.set_hit_pose(invalid).is_err());
            assert_eq!(placement.hit_pose(), None);
            assert!(!placement.place());
        }
    }

    #[test]
    fn view_projection_applies_view_first_and_preserves_webgpu_depth() {
        let view = Mat4::from_translation(Vec3::new(-1.0, 0.0, -2.0)).to_cols_array();
        let projection = [
            2.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.25, 0.0, 0.0, 0.0, 0.5, 1.0,
        ];
        let camera = view_projection(&projection, &view).unwrap();
        assert_eq!(
            camera.transform_point3(Vec3::new(2.0, 0.0, 3.0)),
            Vec3::new(2.0, 0.0, 0.75)
        );
    }

    #[test]
    fn rejects_bad_camera_matrices_and_overflowing_products() {
        let identity = Mat4::IDENTITY.to_cols_array();
        let large = Mat4::from_scale(Vec3::splat(f32::MAX)).to_cols_array();

        assert!(view_projection(&identity[..15], &identity).is_err());
        assert!(view_projection(&[f32::NAN; 16], &identity).is_err());
        assert!(view_projection(&identity, &[f32::INFINITY; 16]).is_err());
        assert!(view_projection(&large, &large).is_err());
    }
}
