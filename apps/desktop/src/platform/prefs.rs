//! Rune uses its own JSON values for preferences. Keep the existing Serde representation
//! of the app's records, including defaults for fields missing from older files.

use rune::prefs::{FromPrefsValue, ToPrefsValue};
use rune::rune_json::{Value, parse_owned};

use super::{RecentStatusMessages, RecentStickers, SavedTheme, Visits};

macro_rules! serde_preference {
    ($ty:ty) => {
        impl ToPrefsValue for $ty {
            fn to_prefs_value(&self) -> Result<Value, String> {
                let json = serde_json::to_string(self).map_err(|error| error.to_string())?;
                parse_owned(&json).map_err(|error| error.to_string())
            }
        }

        impl FromPrefsValue for $ty {
            fn from_prefs_value(value: &Value) -> Option<Self> {
                serde_json::from_str(&value.to_string()).ok()
            }
        }
    };
}

serde_preference!(Visits);
serde_preference!(RecentStickers);
serde_preference!(RecentStatusMessages);
serde_preference!(SavedTheme);
