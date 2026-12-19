// The background push task has to be defined before the app loads, so Android can run it
// while Ember is closed (src/lib/push-task.ts).
import "./src/lib/push-task";
import "expo-router/entry";
