#include <Arduino.h>
#include "esp_camera.h"
#include <WiFi.h>
#include <WebServer.h>

// AI Thinker ESP32-CAM with OV2640 camera.
#define CAM_PIN_PWDN 32
#define CAM_PIN_RESET -1
#define CAM_PIN_XCLK 0
#define CAM_PIN_SIOD 26
#define CAM_PIN_SIOC 27
#define CAM_PIN_D0 5
#define CAM_PIN_D1 18
#define CAM_PIN_D2 19
#define CAM_PIN_D3 21
#define CAM_PIN_D4 36
#define CAM_PIN_D5 39
#define CAM_PIN_D6 34
#define CAM_PIN_D7 35
#define CAM_PIN_VSYNC 25
#define CAM_PIN_HREF 23
#define CAM_PIN_PCLK 22

// The ESP32-S3 is the access point; this camera joins it as a station.
static const char* WIFI_SSID = "RoboticHand-S3";
static const char* WIFI_PASSWORD = "HandCam2026";
static const IPAddress CAMERA_IP(192, 168, 4, 2);
static const IPAddress GATEWAY_IP(192, 168, 4, 1);
static const IPAddress SUBNET_MASK(255, 255, 255, 0);

static const uint32_t WIFI_RETRY_INTERVAL_MS = 8000;
static const uint32_t JPEG_SEND_TIMEOUT_MS = 2500;

WebServer httpServer(80);
bool cameraReady = false;
bool httpServerStarted = false;
uint32_t lastWifiAttemptMs = 0;

bool initializeCamera() {
  camera_config_t config = {};
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = CAM_PIN_D0;
  config.pin_d1 = CAM_PIN_D1;
  config.pin_d2 = CAM_PIN_D2;
  config.pin_d3 = CAM_PIN_D3;
  config.pin_d4 = CAM_PIN_D4;
  config.pin_d5 = CAM_PIN_D5;
  config.pin_d6 = CAM_PIN_D6;
  config.pin_d7 = CAM_PIN_D7;
  config.pin_xclk = CAM_PIN_XCLK;
  config.pin_pclk = CAM_PIN_PCLK;
  config.pin_vsync = CAM_PIN_VSYNC;
  config.pin_href = CAM_PIN_HREF;
  config.pin_sccb_sda = CAM_PIN_SIOD;
  config.pin_sccb_scl = CAM_PIN_SIOC;
  config.pin_pwdn = CAM_PIN_PWDN;
  config.pin_reset = CAM_PIN_RESET;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;
  config.frame_size = FRAMESIZE_QVGA;
  config.jpeg_quality = 14;

  const bool hasPsram = psramFound();
  config.fb_count = hasPsram ? 2 : 1;
  config.grab_mode = hasPsram ? CAMERA_GRAB_LATEST : CAMERA_GRAB_WHEN_EMPTY;
  config.fb_location = hasPsram ? CAMERA_FB_IN_PSRAM : CAMERA_FB_IN_DRAM;

  Serial.printf("[CAM] PSRAM: %s\n", hasPsram ? "available" : "not found");
  const esp_err_t result = esp_camera_init(&config);
  if (result != ESP_OK) {
    Serial.printf("[CAM] Camera init failed: 0x%x\n",
                  static_cast<unsigned int>(result));
    return false;
  }

  Serial.println("[CAM] OV2640 ready (QVGA JPEG)");
  return true;
}

void addCorsAndNoCacheHeaders() {
  httpServer.sendHeader("Access-Control-Allow-Origin", "*");
  httpServer.sendHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  httpServer.sendHeader("Pragma", "no-cache");
}

void handleRoot() {
  httpServer.send(
    200,
    "text/plain",
    "Robotic Hand Camera is online. Open /status to check it or /capture for one JPEG."
  );
}

void handleStatus() {
  addCorsAndNoCacheHeaders();

  String body = "{\"camera\":\"";
  body += cameraReady ? "ready" : "error";
  body += "\",\"wifi\":\"connected\",\"ip\":\"";
  body += WiFi.localIP().toString();
  body += "\"}";

  httpServer.send(200, "application/json", body);
}

void handleCapture() {
  addCorsAndNoCacheHeaders();

  if (!cameraReady) {
    httpServer.send(
      503,
      "text/plain",
      "Camera initialization failed. Check the camera ribbon and Serial Monitor."
    );
    return;
  }

  camera_fb_t* frame = esp_camera_fb_get();
  if (frame == nullptr) {
    Serial.println("[CAM] Capture failed: esp_camera_fb_get returned null");
    httpServer.send(
      503,
      "text/plain",
      "Camera capture failed. Check power and camera ribbon."
    );
    return;
  }

  // Send the JPEG directly from the camera framebuffer to avoid another RAM copy.
  auto& client = httpServer.client();
  httpServer.setContentLength(frame->len);
  httpServer.send(200, "image/jpeg", "");

  size_t sentBytes = 0;
  const uint32_t sendStartedMs = millis();

  while (sentBytes < frame->len &&
         client.connected() &&
         (uint32_t)(millis() - sendStartedMs) < JPEG_SEND_TIMEOUT_MS) {
    const size_t written =
      client.write(frame->buf + sentBytes, frame->len - sentBytes);

    if (written == 0) {
      delay(1);
      continue;
    }

    sentBytes += written;
  }

  if (sentBytes != frame->len) {
    Serial.printf("[CAM] JPEG send incomplete: %u of %u bytes\n",
                  static_cast<unsigned int>(sentBytes),
                  static_cast<unsigned int>(frame->len));
  }

  esp_camera_fb_return(frame);
}

void startHttpServer() {
  if (httpServerStarted) return;

  httpServer.begin();
  httpServerStarted = true;

  Serial.printf("[CAM] Connected. IP=%s, gateway=%s\n",
                WiFi.localIP().toString().c_str(),
                WiFi.gatewayIP().toString().c_str());
  Serial.println("[CAM] HTTP status: http://192.168.4.2/status");
  Serial.println("[CAM] Single JPEG: http://192.168.4.2/capture");
}

void setup() {
  Serial.begin(115200);
  delay(1000);
  Serial.println("\n[CAM] Starting AI Thinker ESP32-CAM...");

  cameraReady = initializeCamera();
  if (!cameraReady) {
    Serial.println("[CAM] Wi-Fi diagnostics will still be available if the AP connection succeeds.");
  }

  httpServer.on("/", HTTP_GET, handleRoot);
  httpServer.on("/status", HTTP_GET, handleStatus);
  httpServer.on("/capture", HTTP_GET, handleCapture);
  httpServer.onNotFound([]() {
    httpServer.send(404, "text/plain", "Not found. Use /status or /capture.");
  });

  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.setAutoReconnect(true);

  const bool staticIpConfigured =
    WiFi.config(CAMERA_IP, GATEWAY_IP, SUBNET_MASK);
  if (!staticIpConfigured) {
    Serial.println("[CAM] Warning: static IP configuration failed.");
  }

  Serial.printf("[CAM] Joining Wi-Fi network: %s\n", WIFI_SSID);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  lastWifiAttemptMs = millis();
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) {
    if (httpServerStarted) {
      httpServer.stop();
      httpServerStarted = false;
    }

    const uint32_t now = millis();
    if ((uint32_t)(now - lastWifiAttemptMs) >= WIFI_RETRY_INTERVAL_MS) {
      lastWifiAttemptMs = now;
      Serial.println("[CAM] Wi-Fi not connected; retrying...");
      WiFi.disconnect();
      WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    }

    delay(25);
    return;
  }

  startHttpServer();
  httpServer.handleClient();
  delay(2);
}