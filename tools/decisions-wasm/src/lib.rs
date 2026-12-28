//! `decisions_tool::call`, exported to JavaScript.
//!
//! One function in, one JSON text out. A failure is the tool's own
//! `{"error": {"code", "message"}}`, returned and not thrown, so a caller reads a
//! declined input the same way the command line prints it.

use wasm_bindgen::prelude::*;

/// Run operation `op` (`questions`, `select`, `list`, `card`, `describe`, `run`,
/// `estimate`) on the JSON text `input`. An empty `input` is `{}`.
#[wasm_bindgen]
pub fn call(op: &str, input: &str) -> String {
    let text = if input.trim().is_empty() { "{}" } else { input };
    let value: serde_json::Value = match serde_json::from_str(text) {
        Ok(v) => v,
        Err(e) => {
            return serde_json::json!({"error": {"code": "bad_input", "message": e.to_string()}})
                .to_string()
        }
    };
    match decisions_tool::call(op, &value) {
        Ok(v) => v.to_string(),
        Err(f) => f.to_json().to_string(),
    }
}

/// The version of this package, as built.
#[wasm_bindgen]
pub fn version() -> String {
    format!("dcs-wasm {}", env!("CARGO_PKG_VERSION"))
}
