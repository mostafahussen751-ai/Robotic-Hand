
void setup() {
  Serial.begin(115200);

  Serial.println("Robotic Hand Receiver Ready");
}

void loop() {
  if (Serial.available()) {

    String data = Serial.readStringUntil('\n');
    data.trim();

    // Check that data contains exactly 5 binary digits
    if (data.length() == 5) {

      bool valid = true;

      for (int i = 0; i < 5; i++) {
        if (data[i] != '0' && data[i] != '1') {
          valid = false;
          break;
        }
      }

      if (valid) {
        Serial.println("Received Finger States:");

        for (int i = 0; i < 5; i++) {
          Serial.print("Finger ");
          Serial.print(i + 1);
          Serial.print(": ");

          Serial.println(data[i] == '1' ? "OPEN" : "CLOSED");
        }

        Serial.println("----------------");
      }
      else {
        Serial.println("Invalid Data!");
      }
    }
    else {
      Serial.println("Invalid Data Length!");
    }
  }
}
