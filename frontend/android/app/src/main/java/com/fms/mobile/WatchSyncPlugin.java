package com.quantech.filscore;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.PluginMethod;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.android.gms.tasks.Task;
import com.google.android.gms.tasks.Tasks;
import com.google.android.gms.wearable.DataItem;
import com.google.android.gms.wearable.PutDataMapRequest;
import com.google.android.gms.wearable.PutDataRequest;
import com.google.android.gms.wearable.Wearable;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.Objects;

@CapacitorPlugin(name = "WatchSync")
public class WatchSyncPlugin extends Plugin {
    private static final String DATA_PATH = "/financial-health/snapshot";
    private static final String DATA_KEY = "snapshot";
    private static final String PREFERENCES = "wear_sync";
    private static final String SNAPSHOT_KEY = "latest_snapshot";
    private static final String USER_KEY = "user_id";
    private static final String REVISION_KEY = "revision";
    private static final String TAG = "WatchSync";

    @Override
    protected void handleOnResume() {
        if (preferences().contains(SNAPSHOT_KEY)) {
            publishSaved().addOnFailureListener(error ->
                    Log.e(TAG, "Unable to republish the saved watch snapshot", error));
        }
    }

    @PluginMethod
    public void setAccount(PluginCall call) {
        String userId = call.getString("userId");
        SharedPreferences preferences = preferences();
        String previousUser = preferences.getString(USER_KEY, null);
        if (!Objects.equals(previousUser, userId) || !preferences.contains(SNAPSHOT_KEY)) {
            try {
                save(WatchSnapshotPayload.forAccount(userId).toString(), userId);
            } catch (JSONException error) {
                call.reject("Unable to reset the watch account", error);
                return;
            }
        }
        publishSaved()
                .addOnSuccessListener(dataItem -> call.resolve())
                .addOnFailureListener(error -> call.reject("Unable to sync the watch account", error));
    }

    @PluginMethod
    public void updateSnapshot(PluginCall call) {
        JSObject snapshot = call.getObject("snapshot");
        if (snapshot == null) {
            call.reject("snapshot is required");
            return;
        }

        String userId = call.getString("userId");
        SharedPreferences preferences = preferences();
        if (userId == null || !userId.equals(preferences.getString(USER_KEY, null))) {
            call.reject("The snapshot must belong to the signed-in phone account");
            return;
        }

        try {
            JSONObject merged = WatchSnapshotPayload.merge(
                    preferences.getString(SNAPSHOT_KEY, null), snapshot, userId);
            save(merged.toString(), userId);
        } catch (JSONException error) {
            call.reject("Unable to save the watch snapshot", error);
            return;
        }

        publishSaved()
                .addOnSuccessListener(dataItem -> call.resolve(result(true, true)))
                .addOnFailureListener(error -> call.reject("Watch snapshot saved but synchronization failed", error));
    }

    private SharedPreferences preferences() {
        return getContext().getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE);
    }

    private synchronized void save(String snapshot, String userId) {
        SharedPreferences preferences = preferences();
        long revision = Math.max(System.currentTimeMillis(), preferences.getLong(REVISION_KEY, 0) + 1);
        preferences.edit()
                .putString(USER_KEY, userId)
                .putString(SNAPSHOT_KEY, snapshot)
                .putLong(REVISION_KEY, revision)
                .apply();
    }

    private synchronized Task<DataItem> publishSaved() {
        Context context = getContext();
        if (GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(context)
                != ConnectionResult.SUCCESS) {
            return Tasks.forException(
                    new IllegalStateException("Google Play services are required for Wear OS synchronization"));
        }

        SharedPreferences preferences = preferences();
        PutDataMapRequest dataMapRequest = PutDataMapRequest.create(DATA_PATH);
        dataMapRequest.getDataMap().putString(DATA_KEY, preferences.getString(SNAPSHOT_KEY, null));
        dataMapRequest.getDataMap().putLong("revision", preferences.getLong(REVISION_KEY, 0));
        PutDataRequest request = dataMapRequest.asPutDataRequest().setUrgent();

        return Wearable.getDataClient(context).putDataItem(request);
    }

    private JSObject result(boolean saved, boolean sent) {
        JSObject result = new JSObject();
        result.put("saved", saved);
        result.put("sent", sent);
        return result;
    }
}