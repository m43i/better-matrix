//! Reading the accessibility tree in tests: what a screen reader finds at an element.

use rune::Runtime;

use crate::state::State;

/// An element as a screen reader finds it. Whatever it doesn't have is empty.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Said {
    pub key: String,
    pub role: String,
    /// What names it: its label, or the text and pictures in it.
    pub name: String,
    pub description: String,
    /// The names of the actions it offers besides a press.
    pub actions: Vec<String>,
    /// Whether it does something when pressed, and whether the keyboard can get to it.
    pub pressable: bool,
    pub focusable: bool,
}

/// The element keyed `key`, unless the tree has none.
pub fn said(rt: &Runtime<State>, key: &str) -> Option<Said> {
    everything(rt).into_iter().find(|said| said.key == key)
}

/// The name of the element keyed `key`; empty when the tree has none.
pub fn name(rt: &Runtime<State>, key: &str) -> String {
    said(rt, key).unwrap_or_default().name
}

/// Every element of the tree, in reading order.
pub fn everything(rt: &Runtime<State>) -> Vec<Said> {
    let tree: serde_json::Value = serde_json::from_str(&rt.accessibility_json().to_string()).expect("the tree is JSON");
    let mut found = Vec::new();
    collect(&tree, &mut found);
    found
}

fn collect(node: &serde_json::Value, found: &mut Vec<Said>) {
    let part = |name: &str| node[name].as_str().unwrap_or_default().to_owned();
    let actions = node["customActions"].as_array().into_iter().flatten();
    let can = |name: &str| node["actions"].as_array().into_iter().flatten().any(|action| action == name);
    found.push(Said {
        key: part("key"),
        role: part("role"),
        name: part("name"),
        description: part("description"),
        actions: actions.filter_map(|action| action["description"].as_str().map(str::to_owned)).collect(),
        pressable: can("click"),
        focusable: can("focus"),
    });
    for child in node["children"].as_array().into_iter().flatten() {
        collect(child, found);
    }
}
