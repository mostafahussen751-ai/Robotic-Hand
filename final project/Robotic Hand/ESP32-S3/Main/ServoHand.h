// ServoHand.h  -  تحكم في 5 سيرفو MG995 (واحد لكل صباع)
// ضعه في نفس فولدر Main.ino (ESP32-S3/Main) وليس داخل فولدر data
#pragma once
#include <Arduino.h>
#include <ESP32Servo.h>

static const int NUM_FINGERS = 5;

// الترتيب: thumb, index, middle, ring, pinky
static const int SERVO_PINS[NUM_FINGERS] = {4, 5, 6, 7, 15};

// ==== المعايرة ====
// زوايا البداية صغيرة وآمنة (±20 حول 90). وسّعها 5 درجات كل مرة.
// لو صباع اتحرك بالعكس بدّل القيمتين بتوعه.
static int OPEN_ANGLE[NUM_FINGERS]   = {70, 70, 70, 70, 70};   // الصباع مفرود
static int CLOSED_ANGLE[NUM_FINGERS] = {110, 110, 110, 110, 110}; // الصباع مثني

// سرعة الحركة: درجات في كل خطوة (كل 15ms). قلّلها لحركة أنعم وتيار أقل.
static const float STEP_DEG = 2.0f;

static Servo fingerServo[NUM_FINGERS];
static float currentAngle[NUM_FINGERS];
static int targetAngle[NUM_FINGERS];
static unsigned long lastServoStep = 0;

inline void servoSetup() {
  ESP32PWM::allocateTimer(0);
  ESP32PWM::allocateTimer(1);
  ESP32PWM::allocateTimer(2);
  ESP32PWM::allocateTimer(3);

  for (int i = 0; i < NUM_FINGERS; i++) {
    fingerServo[i].setPeriodHertz(50);
    currentAngle[i] = OPEN_ANGLE[i];
    targetAngle[i]  = OPEN_ANGLE[i];
    fingerServo[i].attach(SERVO_PINS[i], 600, 2400);
    fingerServo[i].write(OPEN_ANGLE[i]);
    delay(250);  // واحد واحد عشان منسحبش تيار كبير مرة واحدة
  }
  Serial.println("[S3] Servos ready (all fingers open)");
}

// states: 1 = مفتوح, 0 = مقفول
inline void servoApplyStates(const int states[NUM_FINGERS]) {
  for (int i = 0; i < NUM_FINGERS; i++) {
    targetAngle[i] = states[i] ? OPEN_ANGLE[i] : CLOSED_ANGLE[i];
  }
}

// تتنادى في loop() باستمرار: بتحرك السيرفوهات بالتدريج بدون تعطيل السيرفر
inline void servoUpdate() {
  if (millis() - lastServoStep < 15) return;
  lastServoStep = millis();

  for (int i = 0; i < NUM_FINGERS; i++) {
    float diff = targetAngle[i] - currentAngle[i];
    if (diff == 0) continue;

    if (fabsf(diff) <= STEP_DEG) currentAngle[i] = targetAngle[i];
    else currentAngle[i] += (diff > 0 ? STEP_DEG : -STEP_DEG);

    fingerServo[i].write((int)currentAngle[i]);
  }
}
