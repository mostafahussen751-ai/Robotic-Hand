import cv2
import mediapipe as mp
from collections import deque

mp_hands = mp.solutions.hands
mp_draw = mp.solutions.drawing_utils

hands = mp_hands.Hands(
    max_num_hands=1,
    min_detection_confidence=0.7,
    min_tracking_confidence=0.7
)

cap = cv2.VideoCapture(0)

# Store the last 7 readings
history = deque(maxlen=7)

names = ["Thumb", "Index", "Middle", "Ring", "Pinky"]

while cap.isOpened():
    success, frame = cap.read()

    if not success:
        break

    frame = cv2.flip(frame, 1)
    rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    results = hands.process(rgb_frame)

    if results.multi_hand_landmarks:

        for hand_landmarks in results.multi_hand_landmarks:

            mp_draw.draw_landmarks(
                frame,
                hand_landmarks,
                mp_hands.HAND_CONNECTIONS
            )

            landmarks = hand_landmarks.landmark

            # Detect raw finger states
            thumb = 1 if landmarks[4].x < landmarks[3].x else 0
            index = 1 if landmarks[8].y < landmarks[6].y else 0
            middle = 1 if landmarks[12].y < landmarks[10].y else 0
            ring = 1 if landmarks[16].y < landmarks[14].y else 0
            pinky = 1 if landmarks[20].y < landmarks[18].y else 0

            raw_data = [thumb, index, middle, ring, pinky]

            # Add new reading to history
            history.append(raw_data)

            # Calculate stable readings
            stable_data = []

            for i in range(5):
                votes = sum(reading[i] for reading in history)

                if votes > len(history) / 2:
                    stable_data.append(1)
                else:
                    stable_data.append(0)

            # Display results
            for i, name in enumerate(names):

                status = "OPEN" if stable_data[i] == 1 else "CLOSED"

                cv2.putText(
                    frame,
                    f"{name}: {status}",
                    (20, 35 + i * 35),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.65,
                    (0, 255, 0),
                    2
                )

            print(stable_data)

    cv2.imshow("Robotic Hand - Stable Detection", frame)

    if cv2.waitKey(1) & 0xFF == ord('q'):
        break

cap.release()
hands.close()
cv2.destroyAllWindows()