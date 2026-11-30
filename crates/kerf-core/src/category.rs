//! File categorization.
//!
//! Classification is intentionally cheap: extension lookups plus a path context
//! computed once per directory. The context lets us treat `C:\Windows` as System,
//! `%APPDATA%` as App Data, game libraries as Games, etc. without lowercasing a
//! full path for every file.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Category {
    Video,
    Audio,
    Images,
    Documents,
    Archives,
    Development,
    Applications,
    Games,
    AppData,
    AiModels,
    System,
    Other,
}

pub const ALL_CATEGORIES: [Category; 12] = [
    Category::Video,
    Category::Audio,
    Category::Images,
    Category::Documents,
    Category::Archives,
    Category::Development,
    Category::Applications,
    Category::Games,
    Category::AppData,
    Category::AiModels,
    Category::System,
    Category::Other,
];

impl Category {
    pub const COUNT: usize = 12;

    pub fn index(self) -> usize {
        match self {
            Category::Video => 0,
            Category::Audio => 1,
            Category::Images => 2,
            Category::Documents => 3,
            Category::Archives => 4,
            Category::Development => 5,
            Category::Applications => 6,
            Category::Games => 7,
            Category::AppData => 8,
            Category::AiModels => 9,
            Category::System => 10,
            Category::Other => 11,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Category::Video => "Video",
            Category::Audio => "Audio",
            Category::Images => "Images",
            Category::Documents => "Documents",
            Category::Archives => "Archives",
            Category::Development => "Development",
            Category::Applications => "Applications",
            Category::Games => "Games",
            Category::AppData => "App Data",
            Category::AiModels => "AI Models",
            Category::System => "System",
            Category::Other => "Other",
        }
    }

    /// Stable accent used by the UI, the SVG export and documentation.
    pub fn color(self) -> &'static str {
        match self {
            Category::Video => "#D96BF0",
            Category::Audio => "#F06AA8",
            Category::Images => "#F2607A",
            Category::Documents => "#F2C94C",
            Category::Archives => "#A78BFA",
            Category::Development => "#4ADE80",
            Category::Applications => "#2DD4BF",
            Category::Games => "#F59E0B",
            Category::AppData => "#60A5FA",
            Category::AiModels => "#FB923C",
            Category::System => "#64748B",
            Category::Other => "#6B7280",
        }
    }

    /// Simple glyph key consumed by the frontend icon set.
    pub fn icon(self) -> &'static str {
        match self {
            Category::Video => "play",
            Category::Audio => "music",
            Category::Images => "image",
            Category::Documents => "file-text",
            Category::Archives => "archive",
            Category::Development => "code",
            Category::Applications => "app",
            Category::Games => "gamepad",
            Category::AppData => "database",
            Category::AiModels => "cpu",
            Category::System => "monitor",
            Category::Other => "file",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        let s = s.trim().to_ascii_lowercase();
        Some(match s.as_str() {
            "video" => Category::Video,
            "audio" => Category::Audio,
            "images" | "image" => Category::Images,
            "documents" | "document" => Category::Documents,
            "archives" | "archive" => Category::Archives,
            "development" | "code" => Category::Development,
            "applications" | "apps" => Category::Applications,
            "games" | "game" => Category::Games,
            "appdata" | "app-data" => Category::AppData,
            "aimodels" | "ai-models" | "models" => Category::AiModels,
            "system" => Category::System,
            "other" => Category::Other,
            _ => return None,
        })
    }
}

/// Directory context, computed once per scanned directory.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PathContext {
    None,
    System,
    AppData,
    Development,
    Applications,
    Games,
}

impl PathContext {
    pub fn category(self) -> Option<Category> {
        match self {
            PathContext::None => None,
            PathContext::System => Some(Category::System),
            PathContext::AppData => Some(Category::AppData),
            PathContext::Development => Some(Category::Development),
            PathContext::Applications => Some(Category::Applications),
            PathContext::Games => Some(Category::Games),
        }
    }
}

fn contains_any(haystack: &str, needles: &[&str]) -> bool {
    needles.iter().any(|n| haystack.contains(n))
}

/// Determine the semantic context of a directory from its lowercased path.
///
/// Order matters: game libraries win over generic caches, AI model caches win over
/// AppData, and Windows wins over everything.
pub fn context_for_dir(lower_path: &str) -> PathContext {
    let path = lower_path.trim_end_matches(['\\', '/']);

    if path == "c:\\windows" || path.starts_with("c:\\windows\\") {
        return PathContext::System;
    }

    if is_game_library_path(path) {
        return PathContext::Games;
    }

    if contains_any(
        path,
        &[
            "\\appdata\\",
            "\\programdata\\",
            "\\.cache\\",
            "\\caches\\",
            "\\cache\\",
            "\\npm-cache\\",
            "\\pip\\cache\\",
            "\\code\\cache\\",
            "\\code\\cacheddata\\",
        ],
    ) {
        // A model cache is more interesting than "App Data".
        if contains_any(
            path,
            &[
                "\\models\\",
                "\\ollama\\",
                "\\lm-studio\\",
                "\\huggingface\\",
            ],
        ) {
            return PathContext::AppData;
        }
        return PathContext::AppData;
    }

    if contains_any(
        path,
        &[
            "\\node_modules\\",
            "\\target\\debug\\",
            "\\target\\release\\",
            "\\.git\\",
            "\\.cargo\\",
            "\\.rustup\\",
            "\\site-packages\\",
            "\\venv\\",
            "\\.venv\\",
            "\\__pycache__\\",
            "\\.gradle\\",
            "\\.npm\\",
            "\\.nuget\\",
            "\\.m2\\",
            "\\vendor\\",
        ],
    ) {
        return PathContext::Development;
    }

    if path == "c:\\program files"
        || path.starts_with("c:\\program files\\")
        || path == "c:\\program files (x86)"
        || path.starts_with("c:\\program files (x86)\\")
    {
        return PathContext::Applications;
    }

    PathContext::None
}

/// True when the directory is (or is inside) a known game library.
pub fn is_game_library_path(lower_path: &str) -> bool {
    let path = lower_path.trim_end_matches(['\\', '/']);
    let markers = [
        "\\steamapps\\common",
        "\\steamapps\\workshop\\content",
        "\\epic games",
        "\\gog games",
        "\\gog galaxy\\games",
        "\\ea games",
        "\\origin games",
        "\\ubisoft\\ubisoft game launcher\\games",
        "\\xboxgames",
        "\\battle.net",
        "\\riot games",
        "\\amazon games",
        "\\itch\\apps",
    ];
    if markers.iter().any(|m| path.ends_with(m)) {
        return true;
    }
    // Anything below the library folder is a game too.
    markers.iter().any(|m| path.contains(&format!("{m}\\")))
}

/// Classify a file from its name and the context of its parent directory.
pub fn classify_file(name: &str, context: PathContext) -> Category {
    let ext = extension_lower(name);

    // Extensions that are unambiguous regardless of location.
    if let Some(cat) = ext_category(&ext) {
        if cat == Category::AiModels {
            return cat;
        }
    }

    match context {
        PathContext::System => return Category::System,
        PathContext::Games => return Category::Games,
        PathContext::AppData => return Category::AppData,
        PathContext::Development => {
            if let Some(cat) = ext_category(&ext) {
                // Media and documents inside a development tree keep their type;
                // code, archives, binaries and unknowns belong to Development.
                if matches!(
                    cat,
                    Category::Video | Category::Audio | Category::Images | Category::Documents
                ) {
                    return cat;
                }
            }
            return Category::Development;
        }
        PathContext::Applications => {
            if let Some(cat) = ext_category(&ext) {
                if matches!(
                    cat,
                    Category::Applications | Category::Other | Category::Archives
                ) {
                    return Category::Applications;
                }
                return cat;
            }
            return Category::Applications;
        }
        PathContext::None => {}
    }

    ext_category(&ext).unwrap_or(Category::Other)
}

/// Extension-only classification, used by tests and by callers without a path.
pub fn category_for_name(name: &str) -> Category {
    classify_file(name, PathContext::None)
}

fn extension_lower(name: &str) -> String {
    match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() && !ext.is_empty() && ext.len() <= 12 => {
            ext.to_ascii_lowercase()
        }
        _ => String::new(),
    }
}

fn ext_category(ext: &str) -> Option<Category> {
    let cat = match ext {
        // Video
        "mp4" | "mkv" | "avi" | "mov" | "wmv" | "webm" | "m4v" | "mpg" | "mpeg" | "flv"
        | "m2ts" | "mts" | "vob" | "ogv" | "3gp" | "f4v" | "rmvb" | "asf" | "divx" => {
            Category::Video
        }
        // Audio
        "mp3" | "flac" | "wav" | "aac" | "ogg" | "m4a" | "wma" | "opus" | "aiff" | "aif"
        | "mid" | "midi" | "ape" | "alac" | "dsf" | "dff" | "amr" | "oga" => Category::Audio,
        // Images
        "jpg" | "jpeg" | "png" | "gif" | "bmp" | "tif" | "tiff" | "webp" | "heic" | "heif"
        | "raw" | "cr2" | "cr3" | "nef" | "arw" | "dng" | "orf" | "rw2" | "raf" | "pef" | "srw"
        | "psd" | "psb" | "ai" | "eps" | "svg" | "ico" | "avif" | "jxl" | "exr" | "hdr" | "tga"
        | "xcf" | "sketch" | "fig" => Category::Images,
        // Documents
        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "txt" | "md" | "markdown"
        | "rtf" | "odt" | "ods" | "odp" | "epub" | "mobi" | "azw3" | "djvu" | "pages"
        | "numbers" | "key" | "csv" | "tsv" | "log" | "tex" | "srt" | "vtt" | "sub" | "nfo" => {
            Category::Documents
        }
        // Archives & disk images
        "zip" | "rar" | "7z" | "tar" | "gz" | "tgz" | "bz2" | "xz" | "zst" | "lz" | "lz4"
        | "cab" | "iso" | "img" | "vhd" | "vhdx" | "vmdk" | "dmg" | "pkg" | "deb" | "rpm"
        | "apk" | "jar" | "war" | "ear" | "nupkg" | "vsix" | "crx" | "xpi" | "aab" | "pak"
        | "arc" | "lzh" => Category::Archives,
        // Source code, config, build artifacts
        "rs" | "ts" | "tsx" | "js" | "jsx" | "mjs" | "cjs" | "py" | "pyc" | "pyo" | "java"
        | "class" | "kt" | "kts" | "go" | "c" | "h" | "cc" | "cpp" | "cxx" | "hpp" | "hh"
        | "hxx" | "cs" | "fs" | "fsx" | "vb" | "swift" | "m" | "mm" | "php" | "rb" | "pl"
        | "lua" | "dart" | "scala" | "clj" | "cljs" | "hs" | "ex" | "exs" | "erl" | "elm"
        | "zig" | "nim" | "v" | "sol" | "sh" | "bash" | "zsh" | "fish" | "ps1" | "psm1" | "bat"
        | "cmd" | "sql" | "html" | "htm" | "css" | "scss" | "sass" | "less" | "vue" | "svelte"
        | "astro" | "json" | "jsonc" | "json5" | "yaml" | "yml" | "toml" | "ini" | "cfg"
        | "conf" | "xml" | "xsd" | "gradle" | "cmake" | "dockerfile" | "lock" | "rlib"
        | "rmeta" | "pdb" | "obj" | "o" | "a" | "lib" | "map" | "d" | "tsbuildinfo" | "wasm"
        | "wat" => Category::Development,
        // Executables and installed binaries
        "exe" | "msi" | "msix" | "msixbundle" | "appx" | "appxbundle" | "dll" | "sys" | "drv"
        | "ocx" | "cpl" | "scr" | "com" | "app" | "run" | "bin" => Category::Applications,
        // AI / ML weights
        "gguf" | "ggml" | "safetensors" | "onnx" | "ckpt" | "pth" | "pt" | "tflite" | "mlmodel"
        | "h5" | "pb" | "engine" | "plan" | "trt" | "lora" | "sft" => Category::AiModels,
        _ => return None,
    };
    Some(cat)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extensions_are_case_insensitive() {
        assert_eq!(category_for_name("Movie.MKV"), Category::Video);
        assert_eq!(category_for_name("photo.JPG"), Category::Images);
        assert_eq!(category_for_name("weights.GGUF"), Category::AiModels);
    }

    #[test]
    fn dotfiles_are_not_extensions() {
        assert_eq!(category_for_name(".gitignore"), Category::Other);
        assert_eq!(category_for_name("README"), Category::Other);
    }

    #[test]
    fn system_context_wins() {
        assert_eq!(
            classify_file("movie.mp4", PathContext::System),
            Category::System
        );
    }

    #[test]
    fn games_context_wins() {
        assert_eq!(
            classify_file("data.pak", PathContext::Games),
            Category::Games
        );
    }

    #[test]
    fn ai_models_win_over_appdata() {
        assert_eq!(
            classify_file("llama-3.gguf", PathContext::AppData),
            Category::AiModels
        );
    }

    #[test]
    fn development_keeps_media() {
        assert_eq!(
            classify_file("trailer.mp4", PathContext::Development),
            Category::Video
        );
        assert_eq!(
            classify_file("index.ts", PathContext::Development),
            Category::Development
        );
    }

    #[test]
    fn library_paths_are_detected() {
        assert_eq!(
            context_for_dir("d:\\steamlibrary\\steamapps\\common"),
            PathContext::Games
        );
        assert_eq!(
            context_for_dir("c:\\program files\\epic games"),
            PathContext::Games
        );
        assert_eq!(
            context_for_dir("c:\\users\\a\\appdata\\local"),
            PathContext::AppData
        );
        assert_eq!(
            context_for_dir("c:\\program files\\some app"),
            PathContext::Applications
        );
        assert_eq!(
            context_for_dir("f:\\code\\myrepo\\node_modules\\react"),
            PathContext::Development
        );
    }
}
