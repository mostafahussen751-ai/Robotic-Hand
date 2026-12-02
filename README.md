# Robotic Hand Using Computer Vision

## Project Description
This project aims to develop a robotic hand controlled by computer vision. A camera captures the movement of a human hand, and a computer vision system detects whether each of the five fingers is open or closed. The detected finger states are then sent to an ESP32 microcontroller, which controls servo motors to make the robotic hand replicate the human hand movements in real time.

## Project Objectives
- Detect the five fingers using computer vision.
- Determine whether each finger is open or closed independently.
- Transfer finger-state data to the ESP32.
- Control five servo motors to reproduce the detected hand movements.
- Build a standalone robotic hand that operates without a laptop during the final demonstration.

## Hardware Components
- ESP32-S3 development board.
- OV2640 camera module.
- Five SG90 servo motors.
- PCA9685 servo driver.
- 5V external power supply for the servo motors.
- Robotic hand structure.
- Connecting wires and mechanical accessories.

*Note: Hardware components and exact specifications are subject to final compatibility testing.*

## Software and Technologies
- Python
- OpenCV
- MediaPipe
- NumPy
- Arduino IDE
- C++ (ESP32 firmware)

## Project Workflow
1. Capture the human hand using the camera.
2. Detect hand landmarks using computer vision.
3. Identify the open or closed state of each finger.
4. Send the five finger states to the ESP32.
5. Control the servo motors to replicate the human hand movement.

## Repository Structure
```text
Robotic-Hand-CV/
│
├── Computer_Vision/
│   ├── hand_detection.py
│   ├── finger_detection.py
│   └── serial_sender.py
│
├── ESP32/
