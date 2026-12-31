package com.quantech.filscore.wear

import android.content.Context
import android.net.Uri
import android.util.Log
import com.google.android.gms.wearable.DataEvent
import com.google.android.gms.wearable.DataEventBuffer
import com.google.android.gms.wearable.DataItem
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.Wearable
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONObject
import org.json.JSONException

object SnapshotRepository {
    const val DATA_PATH = "/financial-health/snapshot"
    private const val DATA_KEY = "snapshot"
    private const val PREFERENCES = "wear_snapshot"
    private const val SNAPSHOT_KEY = "latest_snapshot"
    private const val REVISION_KEY = "revision"
    private const val SOURCE_KEY = "source"
    private const val TAG = "WatchSync"

    private val mutableSnapshot = MutableStateFlow(WatchSnapshot())
    val snapshot: StateFlow<WatchSnapshot> = mutableSnapshot.asStateFlow()

    fun initialize(context: Context) {
        val appContext = context.applicationContext
        loadSaved(appContext)
        Wearable.getDataClient(appContext)
            .getDataItems(Uri.parse("wear://*$DATA_PATH"))
            .addOnSuccessListener { items ->
                try {
                    for (item in items) {
                        receive(appContext, item)
                    }
                } finally {
                    items.release()
                }
            }
            .addOnFailureListener { error ->
                Log.e(TAG, "Unable to load the phone snapshot from the Data Layer", error)
            }
    }

    fun onDataChanged(context: Context, events: DataEventBuffer) {
        for (event in events) {
            if (event.dataItem.uri.path != DATA_PATH) continue
            when (event.type) {
                DataEvent.TYPE_CHANGED -> receive(context.applicationContext, event.dataItem)
                DataEvent.TYPE_DELETED -> clear(context.applicationContext, event.dataItem)
            }
        }
    }

    @Synchronized
    private fun loadSaved(context: Context) {
        val saved = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
            .getString(SNAPSHOT_KEY, null)
        if (!saved.isNullOrBlank()) {
            try {
                val json = JSONObject(saved)
                mutableSnapshot.value = if (json.isNull("userId")) WatchSnapshot() else WatchSnapshot.fromJson(json)
            } catch (error: JSONException) {
                Log.e(TAG, "Unable to read the saved watch snapshot", error)
                mutableSnapshot.value = WatchSnapshot()
            }
        }
    }

    @Synchronized
    private fun receive(context: Context, item: DataItem) {
        try {
            val dataMap = DataMapItem.fromDataItem(item).dataMap
            val incomingJson = dataMap.getString(DATA_KEY)
            require(!incomingJson.isNullOrBlank()) { "Missing phone snapshot" }
            val incoming = JSONObject(incomingJson)
            require(incoming.has("userId")) { "Missing phone account identity" }
            val revision = dataMap.getLong(REVISION_KEY)
            require(revision > 0) { "Missing snapshot revision" }
            val preferences = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
            val source = item.uri.host
            if (source == preferences.getString(SOURCE_KEY, null) &&
                revision <= preferences.getLong(REVISION_KEY, 0)
            ) return
            val snapshot = if (incoming.isNull("userId")) WatchSnapshot() else WatchSnapshot.fromJson(incoming)
            preferences.edit()
                .putString(SNAPSHOT_KEY, incoming.toString())
                .putString(SOURCE_KEY, source)
                .putLong(REVISION_KEY, revision)
                .apply()
            mutableSnapshot.value = snapshot
        } catch (error: JSONException) {
            Log.e(TAG, "Invalid phone snapshot JSON", error)
        } catch (error: IllegalArgumentException) {
            Log.e(TAG, "Invalid phone Data Layer snapshot", error)
        }
    }

    @Synchronized
    private fun clear(context: Context, item: DataItem) {
        val preferences = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
        if (item.uri.host != preferences.getString(SOURCE_KEY, null)) return
        preferences.edit().remove(SNAPSHOT_KEY).apply()
        mutableSnapshot.value = WatchSnapshot()
    }
}