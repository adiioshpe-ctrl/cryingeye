#include "esp_camera.h"
#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <base64.h> 

// ייבוא קובץ ההגדרות החסויות
#include "secrets.h"

// =========================================================
// הגדרות רשת ומפתחות אבטחה (נטענים מתוך secrets.h)
// =========================================================
// const char* ssid = ssid; // נטען מ-secrets.h
// const char* password = password; // נטען מ-secrets.h
// const char* Gemini_KEY = Gemini_KEY; // נטען מ-secrets.h

const char* Gemini_Model = "gemini-3.1-flash-lite"; 

// =========================================================
// הגדרת פינים עבור לוח ESP32-CAM (מודל AI-THINKER)
// =========================================================
#define PWDN_GPIO_NUM     32
#define RESET_GPIO_NUM    -1
#define XCLK_GPIO_NUM      0
#define SIOD_GPIO_NUM     26
#define SIOC_GPIO_NUM     27
#define Y9_GPIO_NUM       35
#define Y8_GPIO_NUM       34
#define Y7_GPIO_NUM       39
#define Y6_GPIO_NUM       36
#define Y5_GPIO_NUM       21
#define Y4_GPIO_NUM       19
#define Y3_GPIO_NUM       18
#define Y2_GPIO_NUM        5
#define VSYNC_GPIO_NUM    25
#define HREF_GPIO_NUM     23
#define PCLK_GPIO_NUM     22

// הפין החדש והבטוח עבור המוספט
const int MOSFET_PIN = 13; 

unsigned long previousMillis = 0;
const long interval = 60000; // צילום כל דקה

void captureAndAnalyzeWithGemini();
void handleEyeLogic(int peopleCount);
int calculateDripRate(int peopleCount);

void setup() {
  Serial.begin(115200);
  pinMode(MOSFET_PIN, OUTPUT);
  digitalWrite(MOSFET_PIN, LOW); // ברז סגור בהתחלה

  // בדיקת קריטית: האם ה-PSRAM מופעל?
  if (psramFound()) {
    Serial.println("PSRAM is enabled! Memory issues should be resolved.");
  } else {
    Serial.println("WARNING: PSRAM is NOT enabled! Code will likely crash.");
  }

  WiFi.begin(ssid, password);
  Serial.print("Connecting to WiFi");
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println("\nWiFi Connected!");

  camera_config_t config;
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = Y2_GPIO_NUM;
  config.pin_d1 = Y3_GPIO_NUM;
  config.pin_d2 = Y4_GPIO_NUM;
  config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM;
  config.pin_d5 = Y7_GPIO_NUM;
  config.pin_d6 = Y8_GPIO_NUM;
  config.pin_d7 = Y9_GPIO_NUM;
  config.pin_xclk = XCLK_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM; 
  config.pin_sccb_scl = SIOC_GPIO_NUM; 
  config.pin_vsync = VSYNC_GPIO_NUM;
  config.pin_href = HREF_GPIO_NUM;
  config.pin_pclk = PCLK_GPIO_NUM;
  config.pin_pwdn = PWDN_GPIO_NUM;
  config.pin_reset = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;

  config.frame_size = FRAMESIZE_QVGA; 
  config.jpeg_quality = 12; 
  config.fb_count = 1;

  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    Serial.printf("Camera init failed with error 0x%x", err);
    return;
  }

  // צילום בשחור לבן לחיסכון ענק בזיכרון הלוח
  sensor_t * s = esp_camera_sensor_get();
  s->set_special_effect(s, 2); 
  
  Serial.println("--- System Ready: Waiting for first analysis ---");
}

void loop() {
  unsigned long currentMillis = millis();

  if (currentMillis - previousMillis >= interval) {
    previousMillis = currentMillis;
    captureAndAnalyzeWithGemini();
  }
}

void captureAndAnalyzeWithGemini() {
  Serial.println("\n--- תחילת תהליך: מצלם תמונה ---");
  Serial.printf("Free RAM before capture: %u bytes\n", ESP.getFreeHeap());

  camera_fb_t * fb = esp_camera_fb_get();
  if (!fb) {
    Serial.println("שגיאה: לכידת התמונה נכשלה!");
    return;
  }

  Serial.println("הצילום הצליח. משריין זיכרון ומקודד ל-Base64...");
  
  String base64Image;
  base64Image.reserve(fb->len * 1.5); 
  base64Image = base64::encode(fb->buf, fb->len);
  
  esp_camera_fb_return(fb);

  // הדפסת התמונה המקודדת לבקשתכן כדי שתוכלו לבדוק אותה אונליין
  Serial.println("--- תחילת קוד התמונה ---");
  Serial.println(base64Image);
  Serial.println("--- סוף קוד התמונה ---");
  
  Serial.printf("Free RAM after Base64 encoding: %u bytes\n", ESP.getFreeHeap());

  if (WiFi.status() == WL_CONNECTED) {
    HTTPClient http;
    
    String url = "https://generativelanguage.googleapis.com/v1beta/models/";
    url += Gemini_Model;
    url += ":generateContent?key=";
    url += Gemini_KEY;
    
    http.begin(url);
    http.addHeader("Content-Type", "application/json");

    String prompt = "Examine this black and white image carefully. Count the exact number of human beings visible in the frame. Return ONLY a single integer representing the count. If no humans are present, return 0. Do not include any text, words, or punctuation.";
    
    String jsonPayload;
    jsonPayload.reserve(base64Image.length() + 500); 
    
    jsonPayload = "{\"contents\":[{\"parts\":[{\"text\":\"" + prompt + "\"},{\"inline_data\":{\"mime_type\":\"image/jpeg\",\"data\":\"";
    jsonPayload += base64Image;
    jsonPayload += "\"}}]}]}";

    base64Image = ""; 
    Serial.printf("Free RAM before sending HTTP: %u bytes\n", ESP.getFreeHeap());

    Serial.println("שולח בקשה ל-Gemini API...");
    int httpResponseCode = http.POST(jsonPayload);

    jsonPayload = "";
    Serial.printf("Free RAM after sending HTTP: %u bytes\n", ESP.getFreeHeap());

    if (httpResponseCode == 200) {
      String response = http.getString();
      
      DynamicJsonDocument doc(1024); 
      DeserializationError error = deserializeJson(doc, response);

      if (!error) {
        String geminiOutput = doc["candidates"][0]["content"]["parts"][0]["text"];
        geminiOutput.trim(); 
        
        int peopleCount = geminiOutput.toInt(); 
        
        Serial.print("תוצאת הניתוח של Gemini: ");
        Serial.print("מספר אנשים שזוהו: ");
        Serial.println(peopleCount);

        handleEyeLogic(peopleCount);
      } else {
        Serial.println("שגיאה בפיענוח ה-JSON שהתקבל מ-Gemini.");
      }
    } else {
      Serial.print("שגיאה בתקשורת מול השרת. קוד שגיאה: ");
      Serial.println(httpResponseCode);
      Serial.println(http.getString()); 
    }
    http.end();
  } else {
    Serial.println("שגיאה: אין חיבור Wi-Fi!");
  }
}

void handleEyeLogic(int peopleCount) {
  if (peopleCount == 1) {
    int dripRate = calculateDripRate(peopleCount);
    Serial.println("סטטוס: אדם בודד. העין בוכה 💧");
    Serial.print("קצב טפטוף: טיפה כל ");
    Serial.print(dripRate);
    Serial.println(" מילישניות.");
    
    // כאן יחובר קוד ההפעלה הפיזי של המוספט בפין 13
    
  } else if (peopleCount >= 2) {
    Serial.println("סטטוס: זוג או יותר. לא בוכה.");
    digitalWrite(MOSFET_PIN, LOW); 
    
  } else {
    Serial.println("סטטוס: אין אנשים בפריים. הברז סגור.");
    digitalWrite(MOSFET_PIN, LOW); 
  }
}

int calculateDripRate(int peopleCount) {
  int rate = 2000 - (peopleCount * 400); 
  if (rate < 500) rate = 500; 
  return rate;
}
