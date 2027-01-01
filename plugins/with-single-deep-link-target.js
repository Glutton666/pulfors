const { withAndroidManifest } = require("expo/config-plugins");

/**
 * expo-alternate-app-icons copies the deep link filters onto every icon alias
 * while MainActivity keeps them too, so Android would ask which of the two
 * "PulFors" entries should open a pulfors:// link. Aliases only need the launcher.
 *
 * Listed before expo-alternate-app-icons in app.json: manifest changes run from
 * the last plugin to the first, so this one sees the finished aliases.
 */
module.exports = function withSingleDeepLinkTarget(config) {
  return withAndroidManifest(config, (next) => {
    for (const application of next.modResults.manifest.application ?? []) {
      for (const alias of application["activity-alias"] ?? []) {
        if (!alias.$["android:name"]?.startsWith(".MainActivity")) continue;
        alias["intent-filter"] = (alias["intent-filter"] ?? []).filter((filter) =>
          filter.category?.some((category) => category.$["android:name"] === "android.intent.category.LAUNCHER"));
      }
    }
    return next;
  });
};
