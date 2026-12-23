package local.memoraine.mobile;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(SafFolderPlugin.class); // the folder picker for the data folder (must come before super.onCreate)
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
