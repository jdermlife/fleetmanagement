package com.getcapacitor.myapp;

import com.quantech.filscore.WatchSnapshotPayload;
import org.json.JSONObject;
import org.junit.Test;

import static org.junit.Assert.*;

public class WatchSnapshotPayloadTest {
    @Test
    public void partialUpdatesRetainOtherSectionsAndNestedValues() throws Exception {
        String saved = "{\"userId\":\"7\",\"creditHealth\":{\"creditScore\":80,\"trend\":[60]},\"budget\":{\"score\":40}}";
        JSONObject merged = WatchSnapshotPayload.merge(saved,
                new JSONObject("{\"creditHealth\":{\"creditScore\":90}}"), "7");
        assertEquals(90, merged.getJSONObject("creditHealth").getInt("creditScore"));
        assertEquals(60, merged.getJSONObject("creditHealth").getJSONArray("trend").getInt(0));
        assertEquals(40, merged.getJSONObject("budget").getInt("score"));
    }

    @Test
    public void switchingAccountsDoesNotMergePreviousAccountData() throws Exception {
        JSONObject merged = WatchSnapshotPayload.merge(
                "{\"userId\":\"7\",\"budget\":{\"score\":40}}",
                new JSONObject("{\"creditHealth\":{\"creditScore\":90}}"), "8");
        assertFalse(merged.has("budget"));
        assertEquals("8", merged.getString("userId"));
    }

    @Test
    public void logoutProducesAnEmptySnapshotAndExplicitNullClearsValues() throws Exception {
        JSONObject signedOut = WatchSnapshotPayload.forAccount(null);
        assertTrue(signedOut.has("userId"));
        assertTrue(signedOut.isNull("userId"));
        assertEquals(1, signedOut.length());

        JSONObject merged = WatchSnapshotPayload.merge(
                "{\"userId\":\"7\",\"budget\":{\"score\":40}}",
                new JSONObject("{\"budget\":null,\"userId\":\"8\"}"), "7");
        assertTrue(merged.isNull("budget"));
        assertEquals("7", merged.getString("userId"));
    }
}
