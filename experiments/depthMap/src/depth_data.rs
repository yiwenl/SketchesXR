pub(crate) const IDENTITY: [f32; 16] = [
    1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0,
];

pub(crate) fn validate_data(
    width: u32,
    height: u32,
    values: &[f32],
    matrix: &[f32],
    scale: f32,
    max_dimension: u32,
) -> Result<[f32; 16], &'static str> {
    if width == 0 || height == 0 || width > max_dimension || height > max_dimension {
        return Err("Depth dimensions must be positive and fit the GPU texture limit");
    }
    let count = (width as usize)
        .checked_mul(height as usize)
        .ok_or("Depth dimensions exceed the addressable buffer size")?;
    if values.len() != count || width.checked_mul(4).is_none() {
        return Err("Depth data length must equal width times height");
    }
    if !scale.is_finite() || scale <= 0.0 {
        return Err("Depth rawValueToMeters must be positive and finite");
    }
    validate_matrix(matrix)
}

pub(crate) fn validate_matrix(values: &[f32]) -> Result<[f32; 16], &'static str> {
    let matrix: [f32; 16] = values
        .try_into()
        .map_err(|_| "Expected 16 column-major matrix entries")?;
    if !matrix.iter().all(|value| value.is_finite()) {
        return Err("Matrix entries must be finite");
    }
    Ok(matrix)
}

pub(crate) fn validate_range(near: f32, far: f32) -> Result<(), &'static str> {
    if !near.is_finite() || !far.is_finite() || near < 0.0 || far <= near {
        return Err("Depth range must be finite with 0 <= near < far (meters)");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_dimensions_that_cannot_match_an_upload() {
        for (width, height, count) in [(0, 1, 0), (1, 0, 0), (2, 2, 3), (9, 1, 9)] {
            assert!(validate_data(width, height, &vec![1.0; count], &IDENTITY, 1.0, 8).is_err());
        }
        assert!(validate_data(u32::MAX, u32::MAX, &[], &IDENTITY, 1.0, u32::MAX).is_err());
    }

    #[test]
    fn rejects_bad_transforms_and_scales_before_upload() {
        for matrix in [&IDENTITY[..15], &[f32::NAN; 16], &[f32::INFINITY; 16]] {
            assert!(validate_data(1, 1, &[1.0], matrix, 1.0, 8).is_err());
        }
        for scale in [0.0, -1.0, f32::NAN, f32::INFINITY] {
            assert!(validate_data(1, 1, &[1.0], &IDENTITY, scale, 8).is_err());
        }
    }

    #[test]
    fn accepts_invalid_sensor_samples_and_preserves_column_major_transform() {
        let mut matrix = IDENTITY;
        matrix[12] = 0.25;
        assert_eq!(
            validate_data(
                2,
                2,
                &[0.0, -1.0, f32::NAN, f32::INFINITY],
                &matrix,
                0.001,
                8
            ),
            Ok(matrix)
        );
    }

    #[test]
    fn requires_a_finite_nonnegative_increasing_meter_range() {
        for (near, far) in [
            (-0.1, 5.0),
            (2.0, 2.0),
            (3.0, 2.0),
            (0.0, f32::INFINITY),
            (f32::NAN, 5.0),
        ] {
            assert!(validate_range(near, far).is_err());
        }
        assert!(validate_range(0.0, 5.0).is_ok());
        assert!(validate_range(0.5, 1.5).is_ok());
    }
}
