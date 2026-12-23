package local.memoraine.mobile;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;

import androidx.activity.result.ActivityResult;
import androidx.documentfile.provider.DocumentFile;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Lets the app keep its database file in a folder the user picks (for example a Google Drive or OneDrive folder),
 * through Android's folder picker. The app keeps the right to use that folder after a restart.
 */
@CapacitorPlugin(name = "SafFolder")
public class SafFolderPlugin extends Plugin {

    @PluginMethod
    public void pickFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        startActivityForResult(call, intent, "pickResult");
    }

    @ActivityCallback
    private void pickResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.reject("cancelled");
            return;
        }
        Uri uri = result.getData().getData();
        getContext().getContentResolver().takePersistableUriPermission(uri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        DocumentFile dir = DocumentFile.fromTreeUri(getContext(), uri);
        JSObject out = new JSObject();
        out.put("tree", uri.toString());
        out.put("name", dir != null && dir.getName() != null ? dir.getName() : "folder");
        call.resolve(out);
    }

    private DocumentFile find(String tree, String name) {
        DocumentFile dir = DocumentFile.fromTreeUri(getContext(), Uri.parse(tree));
        return dir == null ? null : dir.findFile(name);
    }

    @PluginMethod
    public void stat(PluginCall call) {
        try {
            DocumentFile f = find(call.getString("tree"), call.getString("name"));
            JSObject out = new JSObject();
            out.put("exists", f != null && f.exists());
            if (f != null && f.exists()) out.put("modified", (double) f.lastModified());
            call.resolve(out);
        } catch (Exception e) {
            call.reject("Could not reach the folder: " + e.getMessage());
        }
    }

    @PluginMethod
    public void readFile(PluginCall call) {
        try {
            DocumentFile f = find(call.getString("tree"), call.getString("name"));
            JSObject out = new JSObject();
            if (f == null || !f.exists()) { out.put("exists", false); call.resolve(out); return; }
            try (InputStream in = getContext().getContentResolver().openInputStream(f.getUri())) {
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                byte[] chunk = new byte[64 * 1024];
                int n;
                while (in != null && (n = in.read(chunk)) > 0) buf.write(chunk, 0, n);
                out.put("exists", true);
                out.put("data", Base64.encodeToString(buf.toByteArray(), Base64.NO_WRAP));
                out.put("modified", (double) f.lastModified());
            }
            call.resolve(out);
        } catch (Exception e) {
            call.reject("Could not read from the folder: " + e.getMessage());
        }
    }

    @PluginMethod
    public void writeFile(PluginCall call) {
        try {
            String tree = call.getString("tree"), name = call.getString("name"), data = call.getString("data");
            DocumentFile dir = DocumentFile.fromTreeUri(getContext(), Uri.parse(tree));
            if (dir == null) { call.reject("The folder is not available"); return; }
            DocumentFile f = dir.findFile(name);
            if (f == null || !f.exists()) f = dir.createFile("application/octet-stream", name);
            if (f == null) { call.reject("Could not create the file in the folder"); return; }
            try (OutputStream out = getContext().getContentResolver().openOutputStream(f.getUri(), "wt")) {
                if (out == null) { call.reject("Could not write to the folder"); return; }
                out.write(Base64.decode(data, Base64.DEFAULT));
                out.flush();
            }
            JSObject res = new JSObject();
            res.put("modified", (double) f.lastModified());
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Could not write to the folder: " + e.getMessage());
        }
    }

    @PluginMethod
    public void deleteFile(PluginCall call) {
        try {
            DocumentFile f = find(call.getString("tree"), call.getString("name"));
            if (f != null && f.exists()) f.delete();
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not remove the file: " + e.getMessage());
        }
    }
}
