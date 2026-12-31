package com.quantech.filscore;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.Iterator;

public final class WatchSnapshotPayload {
    private WatchSnapshotPayload() {}

    public static JSONObject forAccount(String userId) throws JSONException {
        return new JSONObject().put("userId", userId == null ? JSONObject.NULL : userId);
    }

    public static JSONObject merge(String saved, JSONObject incoming, String userId) throws JSONException {
        JSONObject existing = saved == null ? forAccount(userId) : new JSONObject(saved);
        if (!userId.equals(existing.optString("userId"))) {
            existing = forAccount(userId);
        }
        JSONObject merged = mergeObjects(existing, incoming);
        merged.put("userId", userId);
        return merged;
    }

    private static JSONObject mergeObjects(JSONObject existing, JSONObject incoming) throws JSONException {
        JSONObject merged = new JSONObject(existing.toString());
        Iterator<String> keys = incoming.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            Object value = incoming.get(key);
            JSONObject previous = merged.optJSONObject(key);
            merged.put(key, value instanceof JSONObject && previous != null
                    ? mergeObjects(previous, (JSONObject) value) : value);
        }
        return merged;
    }
}
