package com.nexus.companion;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * 只读 ContentProvider：把应用缓存目录 updates/ 下的安装包通过 content:// 授权给系统安装器，
 * 避免 Android 7+ 的 FileUriExposedException，且无需引入 AndroidX FileProvider。
 */
public class ApkFileProvider extends ContentProvider {
    public static final String AUTHORITY = "com.nexus.companion.fileprovider";

    @Override
    public boolean onCreate() {
        return true;
    }

    private File resolveFile(Uri uri) throws FileNotFoundException {
        if (getContext() == null || uri == null) {
            throw new FileNotFoundException("invalid uri");
        }
        String name = uri.getLastPathSegment();
        if (name == null || name.isEmpty() || name.contains("/") || name.contains("\\") || name.contains("..")) {
            throw new FileNotFoundException("invalid file name");
        }
        File dir = new File(getContext().getCacheDir(), "updates");
        File target = new File(dir, name);
        try {
            String base = dir.getCanonicalPath() + File.separator;
            if (!target.getCanonicalPath().startsWith(base)) {
                throw new FileNotFoundException("path outside updates dir");
            }
        } catch (java.io.IOException e) {
            throw new FileNotFoundException("invalid path");
        }
        if (!target.exists() || !target.isFile()) {
            throw new FileNotFoundException("apk not found");
        }
        return target;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (mode != null && (mode.contains("w") || mode.contains("t"))) {
            throw new FileNotFoundException("read only provider");
        }
        return ParcelFileDescriptor.open(resolveFile(uri), ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public String getType(Uri uri) {
        return "application/vnd.android.package-archive";
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        try {
            File file = resolveFile(uri);
            String[] cols = projection != null && projection.length > 0
                    ? projection
                    : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
            MatrixCursor cursor = new MatrixCursor(cols, 1);
            Object[] values = new Object[cols.length];
            for (int i = 0; i < cols.length; i++) {
                if (OpenableColumns.DISPLAY_NAME.equals(cols[i])) {
                    values[i] = file.getName();
                } else if (OpenableColumns.SIZE.equals(cols[i])) {
                    values[i] = file.length();
                } else {
                    values[i] = null;
                }
            }
            cursor.addRow(values);
            return cursor;
        } catch (Exception e) {
            return null;
        }
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        return 0;
    }
}
