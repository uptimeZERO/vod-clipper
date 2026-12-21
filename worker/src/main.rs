use serde_json::json;
use std::io::{self, Read};
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

// One bounded window per invocation. A native failure cannot take down Tauri,
// and the caller can cancel inference without waiting for a decoder callback.
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let model = std::env::args().nth(1).ok_or("Expected a model path")?;
    let mut bytes = Vec::new();
    io::stdin().take(310 * 32000 + 1).read_to_end(&mut bytes)?;
    if bytes.is_empty() || bytes.len() % 2 != 0 {
        return Err("Invalid 16 kHz mono PCM window".into());
    }
    let samples: Vec<f32> = bytes
        .chunks_exact(2)
        .map(|pair| i16::from_le_bytes([pair[0], pair[1]]) as f32 / 32768.)
        .collect();
    let mut config = WhisperContextParameters::default();
    config.use_gpu(cfg!(feature = "cuda")).flash_attn(true);
    let ctx = WhisperContext::new_with_params(&model, config)?;
    let mut state = ctx.create_state()?;
    let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
    params.set_language(Some("en"));
    params.set_translate(false);
    params.set_n_threads(4);
    params.set_print_special(false);
    params.set_print_progress(false);
    params.set_print_realtime(false);
    params.set_print_timestamps(false);
    state.full(params, &samples)?;
    let segments: Vec<_> = state
        .as_iter()
        .map(|s| {
            json!({
                "startMs":s.start_timestamp()*10,
                "endMs":s.end_timestamp()*10,
                "text":s.to_string()
            })
        })
        .collect();
    println!("{}", json!(segments));
    Ok(())
}
