use std::path::Path;

fn main() {
    // `bundle.resources` points at the PyInstaller sidecar output (`resources/claude-switch/`),
    // which `desktop/scripts/build-sidecar.sh` creates and which is gitignored. `tauri-build`
    // fails when a resource glob matches nothing, so keep a placeholder there for dev builds and
    // `cargo test` runs before the sidecar exists.
    let sidecar_dir = Path::new("resources/claude-switch");
    if !sidecar_dir.exists() {
        std::fs::create_dir_all(sidecar_dir).expect("create resources/claude-switch placeholder");
        std::fs::write(
            sidecar_dir.join(".placeholder"),
            "Built by desktop/scripts/build-sidecar.sh\n",
        )
        .expect("write resources placeholder");
    }
    tauri_build::build()
}
