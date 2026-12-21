#![cfg_attr(all(windows, feature = "installed"), windows_subsystem = "windows")]
mod credentials;
use serde_json::{json, Value};
use std::{
    fs,
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{DragDropEvent, Manager, State, WindowEvent};

const VIDEO: &[&str] = &[
    "mov", "mp4", "mkv", "m4v", "avi", "webm", "ts", "mxf", "flv",
];

#[derive(Default)]
struct Session {
    selected: Option<PathBuf>,
    source: Option<PathBuf>,
    directory: Option<PathBuf>,
    output: Option<PathBuf>,
    speech: Option<std::process::ChildStdin>,
    running: bool,
    transcript: Option<PathBuf>,
    speech_folder: Option<PathBuf>,
    analysis: Option<PathBuf>,
}
type Shared = Mutex<Session>;

#[cfg(not(feature = "installed"))]
fn root() -> &'static Path {
    Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap()
}

#[cfg(feature = "installed")]
fn root() -> &'static Path {
    static ROOT: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();
    ROOT.get_or_init(|| {
        std::env::current_exe()
            .unwrap()
            .parent()
            .unwrap()
            .join("runtime")
    })
}

fn data_dir() -> PathBuf {
    #[cfg(feature = "installed")]
    return PathBuf::from(std::env::var_os("LOCALAPPDATA").expect("Local AppData"))
        .join("VOD Clipper Data");
    #[cfg(not(feature = "installed"))]
    root().to_owned()
}

fn node() -> Command {
    #[cfg(feature = "installed")]
    let mut cmd = Command::new(root().join("node.exe"));
    #[cfg(not(feature = "installed"))]
    let mut cmd = Command::new("node");
    cmd.current_dir(root()).env("VOD_CLIPPER_DATA", data_dir());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    cmd
}

fn worker(request: Value) -> Result<Value, String> {
    let mut child = node()
        .arg("src/desktop.ts")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Could not start Node.js: {e}"))?;
    child
        .stdin
        .take()
        .unwrap()
        .write_all(request.to_string().as_bytes())
        .map_err(|e| e.to_string())?;
    let output = child.wait_with_output().map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }
    serde_json::from_slice(&output.stdout).map_err(|e| e.to_string())
}

#[tauri::command]
async fn choose(state: State<'_, Shared>, json: bool) -> Result<Option<PathBuf>, String> {
    let path = tauri::async_runtime::spawn_blocking(move || {
        let dialog = rfd::FileDialog::new();
        if json {
            dialog.add_filter("Ranges", &["json"])
        } else {
            dialog.add_filter("Video", VIDEO)
        }
        .pick_file()
    })
    .await
    .map_err(|e| e.to_string())?;
    state.lock().unwrap().selected = path.clone();
    Ok(path)
}

#[tauri::command]
async fn load(state: State<'_, Shared>, file: PathBuf) -> Result<Value, String> {
    if state.lock().unwrap().selected.take().as_ref() != Some(&file) {
        return Err("Select or drop a local file first.".into());
    }
    let ext = file
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase();
    if ext == "json" {
        return fs::read_to_string(file)
            .map(Value::String)
            .map_err(|e| e.to_string());
    }
    if !VIDEO.contains(&ext.as_str()) {
        return Err("Choose a local recording or JSON list.".into());
    }
    let request = json!({"file":file});
    let mut info = tauri::async_runtime::spawn_blocking(move || worker(request))
        .await
        .map_err(|e| e.to_string())??;
    info["name"] = json!(file.file_name().unwrap_or_default().to_string_lossy());
    let mut session = state.lock().unwrap();
    session.source = Some(file);
    session.transcript = None;
    session.analysis = None;
    Ok(info)
}

#[tauri::command]
async fn folder(state: State<'_, Shared>, choose: bool) -> Result<PathBuf, String> {
    if choose {
        let path = tauri::async_runtime::spawn_blocking(|| rfd::FileDialog::new().pick_folder())
            .await
            .map_err(|e| e.to_string())?;
        if path.is_some() {
            state.lock().unwrap().directory = path;
        }
    }
    Ok(state
        .lock()
        .unwrap()
        .directory
        .clone()
        .unwrap_or_else(|| data_dir().join("jobs")))
}

fn export_job(source: &Path, parent: &Path, ranges: Option<Value>) -> Result<Value, String> {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_millis();
    let out = parent.join(format!("selects-{stamp}"));
    let mut request = json!({"file":source,"out":out});
    if let Some(rows) = ranges {
        request["ranges"] = rows;
    }
    let count = worker(request)?;
    Ok(json!({"count":count,"out":out}))
}

#[tauri::command]
async fn export(state: State<'_, Shared>, ranges: Option<Value>) -> Result<Value, String> {
    let file = state
        .lock()
        .unwrap()
        .source
        .clone()
        .ok_or("Select a recording first.")?;
    let dir = folder(state.clone(), false).await?;
    if dir == data_dir().join("jobs") {
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    }
    let result = tauri::async_runtime::spawn_blocking(move || export_job(&file, &dir, ranges))
        .await
        .map_err(|e| e.to_string())??;
    state.lock().unwrap().output = result["out"].as_str().map(PathBuf::from);
    Ok(result)
}

#[tauri::command]
fn open(
    state: State<'_, Shared>,
    speech: Option<bool>,
    analysis: Option<bool>,
) -> Result<(), String> {
    let session = state.lock().unwrap();
    let path = if analysis == Some(true) {
        &session.analysis
    } else if speech == Some(true) {
        &session.speech_folder
    } else {
        &session.output
    };
    let path = path.as_ref().ok_or("No output available.")?;
    Command::new("explorer.exe")
        .arg(path)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn cancel(state: State<'_, Shared>) {
    // EOF also cancels the job if the desktop window is closed.
    state.lock().unwrap().speech.take();
}

#[tauri::command]
async fn transcribe(
    app: tauri::AppHandle,
    stream: u32,
    model: String,
    cpu: bool,
    sample: bool,
    progress: tauri::ipc::Channel<Value>,
) -> Result<Value, String> {
    run_job(
        app,
        json!({"stream":stream,"model":model,"cpu":cpu,"sample":sample}),
        progress,
    )
    .await
}

#[tauri::command]
async fn settings(prefs: Option<Value>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || worker(json!({"action":"settings","prefs":prefs})))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn check_model(
    provider: String,
    model: String,
    value: Option<String>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let key = match value {
            Some(s) => Some(s),
            None => credentials::resolve(&provider)?,
        };
        worker(json!({"action":"checkModel","provider":provider,"model":model,"key":key}))
    })
    .await
    .map_err(|_| "Model lookup failed.".to_string())?
}

#[tauri::command]
async fn transcript_file(app: tauri::AppHandle, action: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Shared>();
        let dialog = rfd::FileDialog::new().add_filter("Transcript", &["json"]);
        if action == "import" {
            let Some(file) = dialog.pick_file() else {
                return Ok(Value::Null);
            };
            let mut info = worker(json!({"action":"import","file":file}))?;
            info["name"] = json!(file.file_name().unwrap_or_default().to_string_lossy());
            let mut session = state.lock().unwrap();
            session.transcript = Some(file);
            session.analysis = None;
            return Ok(info);
        }
        let (file, source) = {
            let s = state.lock().unwrap();
            (
                s.transcript.clone().ok_or("Choose a transcript.")?,
                s.source.clone(),
            )
        };
        if action == "match" {
            return worker(json!({"action":"match","file":file,"source":source}));
        }
        if action != "save" {
            return Err("Invalid transcript operation".to_string());
        }
        if let Some(dest) = dialog.set_file_name("transcript.json").save_file() {
            if dest.extension().and_then(|s| s.to_str()) != Some("json") {
                return Err("Choose a .json filename.".into());
            }
            let bytes = fs::read(file).map_err(|e| e.to_string())?;
            fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(dest)
                .and_then(|mut f| f.write_all(&bytes))
                .map_err(|e| format!("Choose a new filename. {e}"))?;
            return Ok(json!(true));
        }
        Ok(Value::Null)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn highlights(
    app: tauri::AppHandle,
    prefs: Value,
    approval: Option<String>,
    progress: tauri::ipc::Channel<Value>,
) -> Result<Value, String> {
    if let Some(token) = approval {
        return run_job(
            app,
            json!({"action":"analyse","prefs":prefs,"approval":token}),
            progress,
        )
        .await;
    }
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Shared>();
        let (file, directory) = {
            let s = state.lock().unwrap();
            (
                s.transcript.clone().ok_or("Choose a transcript.")?,
                s.directory
                    .clone()
                    .unwrap_or_else(|| data_dir().join("jobs")),
            )
        };
        worker(json!({"action":"estimate","prefs":prefs,"file":file,"directory":directory}))
    })
    .await
    .map_err(|e| e.to_string())?
}

async fn run_job(
    app: tauri::AppHandle,
    mut request: Value,
    progress: tauri::ipc::Channel<Value>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Shared>();
        let mut session = state.lock().unwrap();
        if session.running {
            return Err("A transcription is already running.".to_string());
        }
        let analysis = request["action"] == "analyse";
        request["file"] = if analysis {
            json!(session.transcript.as_ref().ok_or("Choose a transcript.")?)
        } else {
            json!(session.source.as_ref().ok_or("Choose a recording.")?)
        };
        let directory = session
            .directory
            .clone()
            .unwrap_or_else(|| data_dir().join("jobs"));
        request["directory"] = json!(directory);
        if analysis {
            let provider = request["prefs"]["provider"]
                .as_str()
                .ok_or("Choose a provider.")?;
            if provider != "fake" {
                let key = credentials::resolve(provider)?;
                request["key"] = json!(key);
            }
        }
        let mut child = node()
            .arg("src/speech.ts")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .map_err(|e| e.to_string())?;
        let mut input = child.stdin.take().unwrap();
        writeln!(input, "{request}").map_err(|e| e.to_string())?;
        session.speech = Some(input);
        session.running = true;
        drop(session);
        let mut result = Err("Speech process ended unexpectedly.".to_string());
        let lines = BufReader::new(child.stdout.take().unwrap()).lines();
        for line in lines.map_while(Result::ok) {
            let Ok(message) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            if let Some(status) = message.get("progress") {
                let _ = progress.send(status.clone());
            }
            if let Some(error) = message["error"].as_str() {
                result = Err(error.into());
            }
            if let Some(data) = message.get("result") {
                result = Ok(data.clone());
            }
        }
        let _ = child.wait();
        let mut session = state.lock().unwrap();
        session.speech = None;
        session.running = false;
        if let Ok(data) = &result {
            let dir = data["out"].as_str().map(PathBuf::from);
            if analysis {
                session.analysis = dir
            } else {
                session.speech_folder = dir.clone();
                session.transcript = dir.map(|d| d.join("transcript.json"));
                session.analysis = None;
            }
        }
        result
    })
    .await
    .map_err(|e| e.to_string())?
}

fn main() {
    tauri::Builder::default()
        .manage(Shared::default())
        .on_window_event(|window, event| {
            if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
                let state = window.state::<Shared>();
                state.lock().unwrap().selected = if paths.len() == 1 {
                    paths.first().cloned()
                } else {
                    None
                };
            }
        })
        .invoke_handler(tauri::generate_handler![
            choose,
            load,
            folder,
            export,
            open,
            transcribe,
            cancel,
            settings,
            check_model,
            credentials::credential,
            transcript_file,
            highlights
        ])
        .run(tauri::generate_context!())
        .expect("Failed to start VOD Clipper");
}

#[test]
fn desktop_worker_exports_full_and_ranked_timelines() {
    let dir = std::env::temp_dir().join(format!("vod-clipper-test-{}", std::process::id()));
    fs::create_dir(&dir).unwrap();
    assert!(Command::new("node")
        .current_dir(root())
        .arg("scripts/fixture.ts")
        .arg(&dir)
        .status()
        .unwrap()
        .success());
    let file = dir.join("Demo & café.mov");
    let info = worker(json!({"file":file})).unwrap();
    assert_eq!(info["durationMs"], 60000);
    let full = export_job(&file, &dir, None).unwrap();
    let cuts = |job: &Value| -> Value {
        let path = Path::new(job["out"].as_str().unwrap());
        assert!(fs::read_to_string(path.join("selects.xml"))
            .unwrap()
            .contains("Demo%20%26%20caf%C3%A9.mov"));
        serde_json::from_slice(&fs::read(path.join("cuts.json")).unwrap()).unwrap()
    };
    assert_eq!(cuts(&full)[0]["sourceOut"], 1800);
    let rows = serde_json::from_str(include_str!("../../examples/ranges.json")).unwrap();
    let ranked = export_job(&file, &dir, Some(rows)).unwrap();
    assert_eq!(cuts(&ranked)[0]["sourceIn"], 1050);
    fs::remove_dir_all(dir).unwrap();
}
