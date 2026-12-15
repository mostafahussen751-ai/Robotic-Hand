
#include <Arduino.h>
#include <WiFi.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <LittleFS.h>
#include "ServoHand.h"

// ==========================================
// Wi-Fi Configuration
// ==========================================

static const char* AP_SSID = "RoboticHand-S3";
static const char* AP_PASSWORD = "HandCam2026";

static const IPAddress AP_IP(192, 168, 4, 1);
static const IPAddress AP_GATEWAY(192, 168, 4, 1);
static const IPAddress AP_SUBNET(255, 255, 255, 0);

static const IPAddress CAMERA_IP(192, 168, 4, 2);

// ==========================================
// Server Configuration
// ==========================================

WebServer server(80);

DNSServer dnsServer;
const byte DNS_PORT = 53;

bool filesystemReady = false;

// ==========================================
// Finger Tracking Data
// ==========================================

int latestFingerStates[5] = {0, 0, 0, 0, 0};

bool latestHandPresent = false;

uint32_t latestPacketMs = 0;

// ==========================================
// MIME Types
// ==========================================

String getContentType(String filename) {

    if (filename.endsWith(".html")) return "text/html";
    if (filename.endsWith(".css")) return "text/css";
    if (filename.endsWith(".js") || filename.endsWith(".mjs")) return "application/javascript";
    if (filename.endsWith(".json")) return "application/json";
    if (filename.endsWith(".wasm")) return "application/wasm";
    if (filename.endsWith(".task")) return "application/octet-stream";
    if (filename.endsWith(".png")) return "image/png";
    if (filename.endsWith(".jpg")) return "image/jpeg";
    if (filename.endsWith(".jpeg")) return "image/jpeg";
    if (filename.endsWith(".svg")) return "image/svg+xml";
    if (filename.endsWith(".ico")) return "image/x-icon";

    return "text/plain";
}

// ==========================================
// LittleFS File Server
// ==========================================

bool serveFile(String path) {

    if (!filesystemReady) {
        return false;
    }

    if (path == "/") {
        path = "/index.html";
    }

    if (path.indexOf("..") >= 0) {
        server.send(403, "text/plain", "Forbidden");
        return true;
    }

    // Keep large MediaPipe assets compressed in LittleFS. The browser requests
    // the normal .mjs/.js/.wasm URL. Send one explicit gzip header below and
    // stream the file directly so it cannot be added twice by streamFile().
    bool gzipEncoded = false;
    String storedPath = path;
    if (!LittleFS.exists(storedPath) && LittleFS.exists(path + ".gz")) {
        storedPath = path + ".gz";
        gzipEncoded = true;
    }
    if (!LittleFS.exists(storedPath)) {
        return false;
    }

    File file = LittleFS.open(storedPath, "r");

    if (!file || file.isDirectory()) {
        if (file) file.close();
        return false;
    }

    String contentType = getContentType(path);

    server.sendHeader("Cache-Control", "no-store");
    if (gzipEncoded) {
        server.sendHeader("Content-Encoding", "gzip");
    }

    server.send(200, contentType.c_str(), file, file.size());

    file.close();

    return true;
}

// ==========================================
// CORS Helper
// ==========================================

void addCorsHeaders() {

    server.sendHeader(
        "Access-Control-Allow-Origin", "*"
    );

    server.sendHeader(
        "Access-Control-Allow-Methods",
        "GET, POST, OPTIONS"
    );

    server.sendHeader(
        "Access-Control-Allow-Headers",
        "Content-Type"
    );
}

// ==========================================
// Dashboard Handler
// ==========================================

void handleRoot() {

    if (serveFile("/index.html")) {
        return;
    }

    server.send(
        500,
        "text/plain",
        "Mobile application not found. Check LittleFS data upload."
    );
}

// ==========================================
// Status Handler
// ==========================================

void handleStatus() {

    String body =
        "{\"device\":\"ESP32-S3\",\"ap\":\"" +
        String(AP_SSID) +
        "\",\"ip\":\"" +
        WiFi.softAPIP().toString() +
        "\",\"camera_ip\":\"" +
        CAMERA_IP.toString() +
        "\",\"filesystem\":" +
        String(filesystemReady ? "true" : "false") +
        "}";

    addCorsHeaders();

    server.send(
        200,
        "application/json",
        body
    );
}

// ==========================================
// Receive Finger States
// ==========================================

void handleFingerStates() {

    if (!server.hasArg("plain")) {

        addCorsHeaders();

        server.send(
            400,
            "application/json",
            "{\"ok\":false}"
        );

        return;
    }

    String body = server.arg("plain");

    int hp = body.indexOf("\"hand\"");
    int fp = body.indexOf("\"fingers\"");

    int a = body.indexOf('[', fp);
    int b = body.indexOf(']', a);

    if (hp < 0 || fp < 0 || a < 0 || b < 0) {

        addCorsHeaders();

        server.send(
            400,
            "application/json",
            "{\"ok\":false,\"error\":\"bad packet\"}"
        );

        return;
    }

    latestHandPresent =
        body.substring(hp).indexOf("true") >= 0;

    String vals = body.substring(a + 1, b);

    int parsed[5];

    int count = 0;
    int start = 0;

    while (start < vals.length() && count < 5) {

        int comma = vals.indexOf(',', start);

        String t = (comma < 0)
            ? vals.substring(start)
            : vals.substring(start, comma);

        t.trim();

        if (t != "0" && t != "1") {
            break;
        }

        parsed[count++] = t.toInt();

        if (comma < 0) {
            break;
        }

        start = comma + 1;
    }

    if (count != 5) {

        addCorsHeaders();

        server.send(
            400,
            "application/json",
            "{\"ok\":false,\"error\":\"need five 0/1 values\"}"
        );

        return;
    }

    for (int i = 0; i < 5; i++) {
        latestFingerStates[i] = parsed[i];
    }

    latestPacketMs = millis();

    // الموبايل بيبعت fingers=[0,0,0,0,0] مع hand=false لما اليد تختفي.
    // لازم نحرك السيرفو بس لما اليد موجودة، وإلا اليد هتقفل لوحدها.
    if (latestHandPresent) {
        servoApplyStates(latestFingerStates);
    }

    addCorsHeaders();

    server.send(
        200,
        "application/json",
        "{\"ok\":true,\"servo\":\"enabled\"}"
    );
}

// ==========================================
// Read Finger States
// ==========================================

void handleFingerStatus() {

    String body =
        "{\"hand\":" +
        String(latestHandPresent ? "true" : "false") +
        ",\"fingers\":[";

    for (int i = 0; i < 5; i++) {

        if (i > 0) {
            body += ",";
        }

        body += String(latestFingerStates[i]);
    }

    body +=
        "],\"age_ms\":" +
        String(
            latestPacketMs
            ? millis() - latestPacketMs
            : 0
        ) +
        ",\"servo\":\"enabled\"}";

    addCorsHeaders();

    server.send(
        200,
        "application/json",
        body
    );
}

// ==========================================
// Captive Portal Redirect
// ==========================================

void redirectToDashboard() {

    server.sendHeader(
        "Location",
        "http://192.168.4.1/",
        true
    );

    server.send(
        302,
        "text/plain",
        ""
    );
}

// ==========================================
// Not Found Handler
// ==========================================

void handleNotFound() {

    String path = server.uri();

    // Try serving requested application asset.
    if (serveFile(path)) {
        return;
    }

    // Missing assets should return 404,
    // not redirect to index.html.
    if (
        path.endsWith(".js") ||
        path.endsWith(".mjs") ||
        path.endsWith(".css") ||
        path.endsWith(".task") ||
        path.endsWith(".wasm") ||
        path.endsWith(".png") ||
        path.endsWith(".jpg")
    ) {

        server.send(
            404,
            "text/plain",
            "Asset not found: " + path
        );

        return;
    }

    // Other unknown requests go to dashboard.
    redirectToDashboard();
}

// ==========================================
// Setup
// ==========================================

void setup() {

    Serial.begin(115200);

    delay(800);

    Serial.println(
        "\n[ROBOTIC HAND] ESP32-S3 starting"
    );

    // Mount LittleFS
    // IMPORTANT: false = do not format automatically.

    filesystemReady = LittleFS.begin(
        false,
        "/littlefs",
        10,
        "spiffs"
    );

    if (filesystemReady) {

        Serial.println("[S3] LittleFS mounted successfully");

        Serial.printf(
            "[S3] Total space: %u bytes\n",
            LittleFS.totalBytes()
        );

        Serial.printf(
            "[S3] Used space: %u bytes\n",
            LittleFS.usedBytes()
        );

        Serial.println(
            LittleFS.exists("/index.html")
            ? "[S3] index.html found"
            : "[S3] WARNING: index.html missing"
        );

    } else {

        Serial.println(
            "[S3] ERROR: LittleFS mount failed"
        );

    }

    // Start Wi-Fi Access Point

    WiFi.mode(WIFI_AP);

    WiFi.setSleep(false);

    WiFi.softAPConfig(
        AP_IP,
        AP_GATEWAY,
        AP_SUBNET
    );

    if (!WiFi.softAP(
        AP_SSID,
        AP_PASSWORD,
        6,
        false,
        4
    )) {

        Serial.println(
            "[S3] Failed to start Access Point"
        );

        while (true) {
            delay(1000);
        }
    }

    Serial.println(
        "[S3] Access Point started successfully"
    );

    Serial.print("[S3] IP Address: ");
    Serial.println(WiFi.softAPIP());

    // Start Captive Portal DNS

    dnsServer.start(
        DNS_PORT,
        "*",
        AP_IP
    );

    Serial.println(
        "[S3] Captive Portal DNS started"
    );

    // Main Dashboard

    server.on(
        "/",
        HTTP_GET,
        handleRoot
    );

    server.on(
        "/index.html",
        HTTP_GET,
        handleRoot
    );

    // System Status

    server.on(
        "/status",
        HTTP_GET,
        handleStatus
    );

    // Finger Tracking Endpoints

    server.on(
        "/finger-states",
        HTTP_POST,
        handleFingerStates
    );

    server.on(
        "/finger-states",
        HTTP_GET,
        handleFingerStatus
    );

    server.on(
        "/finger-states",
        HTTP_OPTIONS,
        []() {

            addCorsHeaders();

            server.send(204);
        }
    );

    // Android Captive Portal

    server.on(
        "/generate_204",
        HTTP_GET,
        redirectToDashboard
    );

    // Apple Captive Portal

    server.on(
        "/hotspot-detect.html",
        HTTP_GET,
        redirectToDashboard
    );

    // Windows Captive Portal

    server.on(
        "/connecttest.txt",
        HTTP_GET,
        redirectToDashboard
    );

    server.on(
        "/ncsi.txt",
        HTTP_GET,
        redirectToDashboard
    );

    // Other Requests / Application Assets

    server.onNotFound(
        handleNotFound
    );

    // Start Web Server

    server.begin();

    Serial.println(
        "[S3] Web server started"
    );

    Serial.println(
        "[S3] Robotic Hand dashboard ready"
    );

    // Servos: initialise last, after Wi-Fi and the web server are up
    servoSetup();
}

// ==========================================
// Main Loop
// ==========================================

void loop() {

    dnsServer.processNextRequest();

    server.handleClient();

    servoUpdate();

    delay(2);
}
