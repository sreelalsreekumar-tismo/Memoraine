package local.memoraine.mobile;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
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
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;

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
        try {
            getContext().getContentResolver().takePersistableUriPermission(uri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (SecurityException e) {
            call.reject("This app does not let Memoraine keep using the folder after a restart");
            return;
        }
        DocumentFile dir = DocumentFile.fromTreeUri(getContext(), uri);
        JSObject out = new JSObject();
        out.put("tree", uri.toString());
        out.put("name", dir != null && dir.getName() != null ? dir.getName() : "folder");
        call.resolve(out);
    }

    /** A file in the folder, as the app that owns the folder describes it. */
    private static class Entry {
        final Uri uri;
        final long modified;
        final boolean canRename;

        Entry(Uri uri, long modified, boolean canRename) {
            this.uri = uri;
            this.modified = modified;
            this.canRename = canRename;
        }
    }

    private ContentResolver resolver() {
        return getContext().getContentResolver();
    }

    /**
     * The files in the folder by name. Fails when the folder cannot be read (permission gone, app offline, still loading):
     * DocumentFile.findFile would answer "no such file" then, and the caller could not tell that from an empty folder.
     */
    private Map<String, Entry> list(Uri tree) throws IOException {
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        String[] columns = {Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_LAST_MODIFIED, Document.COLUMN_FLAGS};
        try (Cursor c = resolver().query(children, columns, null, null, null)) {
            if (c == null) throw new IOException("the folder did not answer");
            Bundle extras = c.getExtras();
            if (extras != null && extras.getString(DocumentsContract.EXTRA_ERROR) != null) {
                throw new IOException(extras.getString(DocumentsContract.EXTRA_ERROR));
            }
            if (extras != null && extras.getBoolean(DocumentsContract.EXTRA_LOADING, false)) {
                throw new IOException("the folder is still loading");
            }
            Map<String, Entry> out = new HashMap<>();
            while (c.moveToNext()) {
                Uri uri = DocumentsContract.buildDocumentUriUsingTree(tree, c.getString(0));
                boolean canRename = (c.getInt(3) & Document.FLAG_SUPPORTS_RENAME) != 0;
                out.put(c.getString(1), new Entry(uri, c.isNull(2) ? 0 : c.getLong(2), canRename));
            }
            return out;
        }
    }

    private static final String NEW = ".new", OLD = ".old";

    /**
     * The file, or null when the folder does not have it. If a save was stopped between taking the old file away and putting the
     * new one in its place, that is finished first: the new file was complete by then.
     */
    private Entry find(Uri tree, String name) throws IOException {
        Map<String, Entry> files = list(tree);
        Entry old = files.get(name + OLD);
        if (files.containsKey(name) || old == null) return files.get(name);
        Entry fresh = files.get(name + NEW);
        DocumentsContract.renameDocument(resolver(), (fresh != null ? fresh : old).uri, name);
        if (fresh != null) DocumentsContract.deleteDocument(resolver(), old.uri);
        return list(tree).get(name);
    }

    private Uri create(Uri tree, String name) throws IOException {
        Uri dir = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        Uri uri = DocumentsContract.createDocument(resolver(), dir, "application/octet-stream", name);
        if (uri == null) throw new IOException("the file could not be created");
        return uri;
    }

    private void write(Uri file, byte[] bytes) throws IOException {
        try (OutputStream out = resolver().openOutputStream(file, "wt")) {
            if (out == null) throw new IOException("the file could not be written");
            out.write(bytes);
            out.flush();
        }
    }

    private Uri tree(PluginCall call) {
        return Uri.parse(call.getString("tree"));
    }

    @PluginMethod
    public void stat(PluginCall call) {
        try {
            Entry f = find(tree(call), call.getString("name"));
            JSObject out = new JSObject();
            out.put("exists", f != null);
            if (f != null) out.put("modified", (double) f.modified);
            call.resolve(out);
        } catch (Exception e) {
            call.reject("Could not reach the folder: " + e.getMessage());
        }
    }

    @PluginMethod
    public void readFile(PluginCall call) {
        try {
            Entry f = find(tree(call), call.getString("name"));
            JSObject out = new JSObject();
            if (f == null) { out.put("exists", false); call.resolve(out); return; }
            try (InputStream in = resolver().openInputStream(f.uri)) {
                if (in == null) throw new IOException("the file could not be opened");
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                byte[] chunk = new byte[64 * 1024];
                int n;
                while ((n = in.read(chunk)) > 0) buf.write(chunk, 0, n);
                out.put("exists", true);
                out.put("data", Base64.encodeToString(buf.toByteArray(), Base64.NO_WRAP));
                out.put("modified", (double) f.modified);
            }
            call.resolve(out);
        } catch (Exception e) {
            call.reject("Could not read from the folder: " + e.getMessage());
        }
    }

    /**
     * With swap = true the new content is written to a second file, which then takes the place of the old one, so a save that is
     * interrupted never leaves half a file under the real name. Not every app that offers folders can rename: then the file is
     * written in place, and the app falls back to its own copy if that was interrupted.
     */
    @PluginMethod
    public void writeFile(PluginCall call) {
        try {
            Uri tree = tree(call);
            String name = call.getString("name");
            byte[] bytes = Base64.decode(call.getString("data"), Base64.DEFAULT);
            Entry f = find(tree, name);
            if (Boolean.TRUE.equals(call.getBoolean("swap", false)) && f != null && f.canRename) {
                Map<String, Entry> files = list(tree);
                for (String left : new String[] {name + NEW, name + OLD}) { // from a save that was interrupted; the real file is there, so they are not needed
                    if (files.containsKey(left)) DocumentsContract.deleteDocument(resolver(), files.get(left).uri);
                }
                Uri fresh = create(tree, name + NEW);
                write(fresh, bytes);
                Uri old = DocumentsContract.renameDocument(resolver(), f.uri, name + OLD);
                DocumentsContract.renameDocument(resolver(), fresh, name);
                DocumentsContract.deleteDocument(resolver(), old != null ? old : f.uri);
            } else {
                write(f != null ? f.uri : create(tree, name), bytes);
            }
            Entry now = find(tree, name);
            if (now == null) throw new IOException("the file is not in the folder after saving");
            JSObject res = new JSObject();
            res.put("modified", (double) now.modified);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Could not write to the folder: " + e.getMessage());
        }
    }

    @PluginMethod
    public void deleteFile(PluginCall call) {
        try {
            Entry f = find(tree(call), call.getString("name"));
            if (f != null) DocumentsContract.deleteDocument(resolver(), f.uri);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not remove the file: " + e.getMessage());
        }
    }
}
