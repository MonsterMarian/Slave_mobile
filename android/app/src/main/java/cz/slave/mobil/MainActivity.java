package cz.slave.mobil;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

import cz.slave.mobil.calls.CallRecorderPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(CallRecorderPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
