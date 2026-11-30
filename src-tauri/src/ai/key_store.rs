const SERVICE: &str = "Kerf";
const LEGACY_SERVICE: &str = "DiskManager";
const LEGACY_ACCOUNT: &str = "opencode-api-key";
const OPENCODE_ID: &str = "opencode";

fn account(provider_id: &str) -> String {
    format!("ai-key:{provider_id}")
}

fn entry(service: &str, account: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(service, account)
        .map_err(|error| format!("Could not open Windows Credential Manager: {error}"))
}

fn read(service: &str, account: &str) -> Result<Option<String>, String> {
    match entry(service, account)?.get_password() {
        Ok(key) => Ok(Some(key)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(format!(
            "Could not read the API key from Windows Credential Manager: {error}"
        )),
    }
}

fn delete_entry(service: &str, account: &str) -> Result<(), String> {
    match entry(service, account)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(format!(
            "Could not remove the API key from Windows Credential Manager: {error}"
        )),
    }
}

pub fn set_key(provider_id: &str, key: &str) -> Result<(), String> {
    let provider_id = provider_id.trim();
    entry(SERVICE, &account(provider_id))?
        .set_password(key)
        .map_err(|error| {
            format!("Could not save the API key in Windows Credential Manager: {error}")
        })?;
    // Remove credentials written by the pre-rename "DiskManager" service.
    let _ = delete_entry(LEGACY_SERVICE, &account(provider_id));
    if provider_id == OPENCODE_ID {
        let _ = delete_entry(SERVICE, LEGACY_ACCOUNT);
        let _ = delete_entry(LEGACY_SERVICE, LEGACY_ACCOUNT);
    }
    Ok(())
}

pub fn get_key(provider_id: &str) -> Result<Option<String>, String> {
    let provider_id = provider_id.trim();
    let account = account(provider_id);
    if let Some(key) = read(SERVICE, &account)? {
        return Ok(Some(key));
    }
    if let Some(key) = read(LEGACY_SERVICE, &account)? {
        // Migrate the old service entry to the new name on first read.
        if entry(SERVICE, &account)?.set_password(&key).is_ok() {
            let _ = delete_entry(LEGACY_SERVICE, &account);
        }
        return Ok(Some(key));
    }
    if provider_id == OPENCODE_ID {
        for service in [SERVICE, LEGACY_SERVICE] {
            if let Some(key) = read(service, LEGACY_ACCOUNT)? {
                return Ok(Some(key));
            }
        }
    }
    Ok(None)
}

pub fn delete_key(provider_id: &str) -> Result<(), String> {
    let provider_id = provider_id.trim();
    delete_entry(SERVICE, &account(provider_id))?;
    let _ = delete_entry(LEGACY_SERVICE, &account(provider_id));
    if provider_id == OPENCODE_ID {
        delete_entry(SERVICE, LEGACY_ACCOUNT)?;
        let _ = delete_entry(LEGACY_SERVICE, LEGACY_ACCOUNT);
    }
    Ok(())
}

pub fn hint(key: &str) -> String {
    let key = key.trim();
    let length = key.chars().count();
    if length <= 10 {
        return "••••••".to_string();
    }
    let prefix: String = key.chars().take(6).collect();
    let suffix: String = key
        .chars()
        .skip(length.saturating_sub(4))
        .collect::<String>();
    format!("{prefix}…{suffix}")
}

#[cfg(test)]
mod tests {
    use super::{account, hint};

    #[test]
    fn hint_masks_the_middle() {
        assert_eq!(hint("oc_sk_1234567890abcdef"), "oc_sk_…cdef");
        assert_eq!(hint("short"), "••••••");
    }

    #[test]
    fn accounts_are_namespaced_by_provider() {
        assert_eq!(account("opencode"), "ai-key:opencode");
        assert_eq!(account("lmstudio"), "ai-key:lmstudio");
    }
}
