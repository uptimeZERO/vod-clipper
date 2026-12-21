// Keep credential storage independent from UI preferences and provider transport.
use keyring::{Entry, Error};

fn entry(provider: &str) -> Result<Entry, String> {
    if !matches!(provider, "openai" | "gemini") {
        return Err("Unknown provider".into());
    }
    #[cfg(not(test))]
    let service = "local.vodclipper.desktop";
    #[cfg(test)]
    let service = &format!("local.vodclipper.desktop.test.{}", std::process::id());
    Entry::new(service, provider).map_err(|_| "Cannot access the OS credential store.".into())
}

#[test]
#[ignore = "Uses disposable test-only credentials in the native OS store"]
fn separate_provider_credentials() {
    tauri::async_runtime::block_on(async {
        for provider in ["openai", "gemini"] {
            assert!(get(provider).unwrap().is_none());
        }
        for provider in ["openai", "gemini"] {
            assert!(
                credential(provider.into(), Some(format!("dummy-{provider}")), false)
                    .await
                    .unwrap()
            );
        }
        let a = get("openai").unwrap();
        let b = get("gemini").unwrap();
        for provider in ["openai", "gemini"] {
            assert!(!credential(provider.into(), None, true).await.unwrap());
            assert!(get(provider).unwrap().is_none());
        }
        assert_eq!(a.as_deref(), Some("dummy-openai"));
        assert_eq!(b.as_deref(), Some("dummy-gemini"));
    });
}
pub fn resolve(provider: &str) -> Result<Option<String>, String> {
    Ok(get(provider)?.or_else(|| {
        std::env::var(if provider == "gemini" {
            "GEMINI_API_KEY"
        } else {
            "OPENAI_API_KEY"
        })
        .ok()
    }))
}
fn get(provider: &str) -> Result<Option<String>, String> {
    match entry(provider)?.get_password() {
        Ok(key) => Ok(Some(key)),
        Err(Error::NoEntry) => Ok(None),
        Err(_) => Err("Cannot read the OS credential store.".into()),
    }
}

#[tauri::command]
pub async fn credential(
    provider: String,
    value: Option<String>,
    remove: bool,
) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let item = entry(&provider)?;
        if remove {
            match item.delete_credential() {
                Ok(()) | Err(Error::NoEntry) => return Ok(false),
                _ => return Err("Cannot delete the credential.".to_string()),
            }
        }
        if let Some(key) = value {
            if key.trim().is_empty() || key.contains(['\n', '\r']) {
                return Err("Enter a valid API key.".into());
            }
            item.set_password(key.trim())
                .map_err(|_| "Cannot save the credential.")?;
            return Ok(true);
        }
        Ok(get(&provider)?.is_some())
    })
    .await
    .map_err(|_| "Credential operation failed.")?
}
