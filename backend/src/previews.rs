//! Smaller copies of the stored pictures: `/api/files/{id}?w=400`.
//!
//! Lists show pictures of 50 to 400 px, while the originals have up to 1600 x 1200 px and,
//! uploaded with Safari before the app checked for it, are PNGs of 2 MB. A copy is made
//! when it is first asked for and kept in the store next to the originals, so pictures
//! from before have copies too. The originals stay as they are.

use std::io::Cursor;

use anyhow::{Context, bail};
use axum::body::Bytes;
use fast_image_resize::Resizer;
use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader};
use object_store::path::Path as ObjectPath;
use object_store::{ObjectStoreExt, PutPayload};
use uuid::Uuid;

use crate::AppState;

/// The widths there are, so nobody can fill the disk with copies of every size. The app
/// names them in `src/lib/pictures.ts`. The largest is the width of an upload: the same
/// picture, but small also where the original is a PNG.
pub const WIDTHS: [u32; 4] = [160, 400, 800, 1600];
const QUALITY: f32 = 80.0;
/// 100 MB of memory while a copy is made. Uploads of the app have 2 megapixels; a file of
/// 10 MB made to be large when unpacked must not take the server down.
const MAX_PIXELS: u64 = 25_000_000;

/// The copy that serves `width`: the next larger one, the largest for everything above.
pub fn width_for(width: u32) -> u32 {
    WIDTHS
        .into_iter()
        .find(|step| *step >= width)
        .unwrap_or(WIDTHS[WIDTHS.len() - 1])
}

fn object_path(file: Uuid, width: u32) -> ObjectPath {
    ObjectPath::from(format!("previews/{file}-{width}"))
}

/// Where the copies of a file are, to delete them with it.
pub fn object_paths(file: Uuid) -> impl Iterator<Item = ObjectPath> {
    WIDTHS
        .into_iter()
        .map(move |width| object_path(file, width))
}

/// How many copies are made at the same time: half of the cores, the others stay free for
/// the cash desks when a catalog is opened for the first time.
pub fn parallel_renders() -> usize {
    std::thread::available_parallelism().map_or(1, |cores| (cores.get() / 2).max(1))
}

/// The bytes of the copy, made now if there is none yet; None where the original serves.
/// `storage_key` is the original's.
pub async fn load(
    state: &AppState,
    file: Uuid,
    storage_key: &str,
    width: u32,
) -> anyhow::Result<Option<Bytes>> {
    let path = object_path(file, width);
    if let Some(copy) = stored(state, &path).await? {
        return Ok(copy.smaller());
    }
    // Only now the original: the visitors of a catalog opened for the first time wait here
    // by the hundreds, each with a picture of 2 MB would be more memory than there is
    let _permit = state.previews.acquire().await?;
    // Made by another request while this one waited
    if let Some(copy) = stored(state, &path).await? {
        return Ok(copy.smaller());
    }
    let original = state
        .storage
        .get(&ObjectPath::from(storage_key))
        .await?
        .bytes()
        .await?;
    let copy = match tokio::task::spawn_blocking(move || smaller_copy(&original, width)).await {
        Ok(Ok(Some(copy))) => Stored(copy.into()),
        Ok(Ok(None)) => Stored::ORIGINAL_SERVES,
        Ok(Err(err)) => {
            tracing::warn!(%file, error = %err, "no preview of this picture");
            Stored::ORIGINAL_SERVES
        }
        Err(err) => {
            tracing::error!(%file, error = %err, "preview panicked");
            Stored::ORIGINAL_SERVES
        }
    };
    // Without room on the disk the visitors still get their pictures
    if let Err(err) = state
        .storage
        .put(&path, PutPayload::from_bytes(copy.0.clone()))
        .await
    {
        tracing::error!(%file, error = %err, "preview not stored");
    }
    Ok(copy.smaller())
}

/// What the store has for a width: the copy, or nothing in it where the original serves,
/// so that is not worked out again for every visitor.
struct Stored(Bytes);

impl Stored {
    const ORIGINAL_SERVES: Self = Self(Bytes::new());

    fn smaller(self) -> Option<Bytes> {
        (!self.0.is_empty()).then_some(self.0)
    }
}

async fn stored(state: &AppState, path: &ObjectPath) -> anyhow::Result<Option<Stored>> {
    match state.storage.get(path).await {
        Ok(object) => Ok(Some(Stored(object.bytes().await?))),
        Err(object_store::Error::NotFound { .. }) => Ok(None),
        Err(err) => Err(err.into()),
    }
}

/// The copy, or None if it would not be smaller.
fn smaller_copy(original: &[u8], width: u32) -> anyhow::Result<Option<Vec<u8>>> {
    if !needs_copy(original, width)? {
        return Ok(None);
    }
    let copy = render(original, width)?;
    Ok((copy.len() < original.len()).then_some(copy))
}

fn reader(bytes: &[u8]) -> anyhow::Result<ImageReader<Cursor<&[u8]>>> {
    // By content: imported files can have the wrong type in the database
    Ok(ImageReader::new(Cursor::new(bytes)).with_guessed_format()?)
}

/// Whether a copy of this width can be smaller, by the header only. A JPEG or WebP that is
/// narrow enough stays as it is: encoding it again only costs quality.
fn needs_copy(original: &[u8], width: u32) -> anyhow::Result<bool> {
    let reader = reader(original)?;
    let png = reader.format() == Some(ImageFormat::Png);
    let mut decoder = reader.into_decoder()?;
    let (w, h) = decoder.dimensions();
    if u64::from(w) * u64::from(h) > MAX_PIXELS {
        bail!("{w} x {h} pixels are too many");
    }
    let shown = if turned(&mut decoder)? { h } else { w };
    Ok(png || shown > width)
}

/// Photos taken upright can be stored lying, with a note to turn them.
fn turned(decoder: &mut impl ImageDecoder) -> anyhow::Result<bool> {
    use image::metadata::Orientation::{Rotate90, Rotate90FlipH, Rotate270, Rotate270FlipH};
    Ok(matches!(
        decoder.orientation()?,
        Rotate90 | Rotate270 | Rotate90FlipH | Rotate270FlipH
    ))
}

/// The picture as WebP, at most `width` wide.
fn render(original: &[u8], width: u32) -> anyhow::Result<Vec<u8>> {
    let mut decoder = reader(original)?.into_decoder()?;
    let orientation = decoder.orientation()?;
    let mut picture = DynamicImage::from_decoder(decoder)?;
    // The copy has no note to turn it, so it is turned
    picture.apply_orientation(orientation);
    let picture = if picture.color().has_alpha() {
        DynamicImage::ImageRgba8(picture.into_rgba8())
    } else {
        DynamicImage::ImageRgb8(picture.into_rgb8())
    };
    let picture = shrink(picture, width)?;
    let layout = if picture.color().has_alpha() {
        webp::PixelLayout::Rgba
    } else {
        webp::PixelLayout::Rgb
    };
    let encoded = webp::Encoder::new(
        picture.as_bytes(),
        layout,
        picture.width(),
        picture.height(),
    )
    .encode_simple(false, QUALITY)
    .map_err(|err| anyhow::anyhow!("WebP: {err:?}"))?;
    Ok(encoded.to_vec())
}

fn shrink(picture: DynamicImage, width: u32) -> anyhow::Result<DynamicImage> {
    if picture.width() <= width {
        return Ok(picture);
    }
    let height = u64::from(picture.height()) * u64::from(width) / u64::from(picture.width());
    let height = u32::try_from(height.max(1))?;
    let mut small = DynamicImage::new(width, height, picture.color());
    Resizer::new()
        .resize(&picture, &mut small, None)
        .context("resizing")?;
    Ok(small)
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Rgb, RgbImage, Rgba, RgbaImage};

    fn encoded(picture: &DynamicImage, format: ImageFormat) -> Vec<u8> {
        let mut bytes = Cursor::new(Vec::new());
        picture.write_to(&mut bytes, format).unwrap();
        bytes.into_inner()
    }

    /// Red on the left, blue on the right
    fn two_colors(width: u32, height: u32) -> DynamicImage {
        DynamicImage::ImageRgb8(RgbImage::from_fn(width, height, |x, _| {
            if x < width / 2 {
                Rgb([255, 0, 0])
            } else {
                Rgb([0, 0, 255])
            }
        }))
    }

    #[test]
    fn the_next_larger_width_serves() {
        assert_eq!(width_for(0), 160);
        assert_eq!(width_for(160), 160);
        assert_eq!(width_for(161), 400);
        assert_eq!(width_for(1600), 1600);
        assert_eq!(width_for(u32::MAX), 1600);
    }

    #[test]
    fn copies_keep_the_shape_and_are_never_larger() {
        let png = encoded(&two_colors(900, 1200), ImageFormat::Png);
        let small = image::load_from_memory(&render(&png, 400).unwrap()).unwrap();
        assert_eq!((small.width(), small.height()), (400, 533));
        let same = image::load_from_memory(&render(&png, 1600).unwrap()).unwrap();
        assert_eq!((same.width(), same.height()), (900, 1200));
        // A line stays a line
        let line = encoded(&two_colors(2000, 1), ImageFormat::Png);
        let line = image::load_from_memory(&render(&line, 160).unwrap()).unwrap();
        assert_eq!((line.width(), line.height()), (160, 1));
    }

    #[test]
    fn only_pngs_and_wide_pictures_need_a_copy() {
        let picture = two_colors(300, 200);
        let png = encoded(&picture, ImageFormat::Png);
        let jpeg = encoded(&picture, ImageFormat::Jpeg);
        assert!(needs_copy(&png, 400).unwrap());
        assert!(!needs_copy(&jpeg, 400).unwrap());
        assert!(needs_copy(&jpeg, 160).unwrap());
        assert!(needs_copy(b"\x89PNG\r\n\x1a\nbroken", 160).is_err());
    }

    #[test]
    fn pictures_that_unpack_to_too_many_pixels_are_refused() {
        // Only the header counts: the size of the picture in a PNG of a few bytes
        let mut png = encoded(&two_colors(2, 2), ImageFormat::Png);
        png[16..20].copy_from_slice(&30_000u32.to_be_bytes());
        png[20..24].copy_from_slice(&30_000u32.to_be_bytes());
        let mut checksum = flate2::Crc::new();
        checksum.update(&png[12..29]);
        png[29..33].copy_from_slice(&checksum.sum().to_be_bytes());
        let err = needs_copy(&png, 160).unwrap_err();
        assert!(err.to_string().contains("too many"), "{err}");
    }

    #[test]
    fn photos_with_a_note_to_turn_them_are_turned() {
        let mut jpeg = encoded(&two_colors(600, 300), ImageFormat::Jpeg);
        // An EXIF block after the start of the file: orientation 6, turn right by 90°
        let exif = b"\xFF\xE1\x00\x22Exif\0\0II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0\x06\0\0\0\0\0\0\0";
        jpeg.splice(2..2, exif.iter().copied());
        // 300 px wide as shown
        assert!(!needs_copy(&jpeg, 400).unwrap());
        assert!(needs_copy(&jpeg, 160).unwrap());
        let small = image::load_from_memory(&render(&jpeg, 160).unwrap())
            .unwrap()
            .into_rgb8();
        assert_eq!((small.width(), small.height()), (160, 320));
        // What was on the left is at the top
        assert!(small.get_pixel(80, 40)[0] > 200);
        assert!(small.get_pixel(80, 280)[2] > 200);
    }

    #[test]
    fn transparent_pictures_stay_transparent() {
        let logo = DynamicImage::ImageRgba8(RgbaImage::from_fn(400, 400, |x, _| {
            if x < 200 {
                Rgba([0, 0, 0, 0])
            } else {
                Rgba([255, 255, 0, 255])
            }
        }));
        let png = encoded(&logo, ImageFormat::Png);
        let small = image::load_from_memory(&render(&png, 160).unwrap())
            .unwrap()
            .into_rgba8();
        assert_eq!(small.get_pixel(20, 80)[3], 0);
        assert_eq!(small.get_pixel(140, 80)[3], 255);
    }
}
