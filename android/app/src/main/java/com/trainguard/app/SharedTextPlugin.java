package com.trainguard.app;

import android.content.Intent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Receives a ticket shared from another app, such as Share on the IRCTC message in Messages.
 * The text goes straight to the page and is never written anywhere on the way.
 */
@CapacitorPlugin(name = "SharedText")
public class SharedTextPlugin extends Plugin {

    // A ticket is a few hundred characters and an email a few thousand. Anything longer isn't one.
    private static final int LONGEST = 20000;

    private String text;

    @Override
    public void load() {
        keep(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (keep(intent)) notifyListeners("shared", new JSObject());
    }

    private boolean keep(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return false;
        // Opening the app again from Recents repeats the old intent, and that ticket is already dealt with.
        boolean old = (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        CharSequence shared = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        intent.setAction(Intent.ACTION_MAIN);
        intent.removeExtra(Intent.EXTRA_TEXT);
        if (old) return false;
        text = shared == null ? "" : shared.length() > LONGEST ? shared.subSequence(0, LONGEST).toString() : shared.toString();
        return true;
    }

    /** Hands over the shared text once. No text means nothing was shared since the last call. */
    @PluginMethod
    public void take(PluginCall call) {
        JSObject result = new JSObject();
        if (text != null) result.put("text", text);
        text = null;
        call.resolve(result);
    }
}
