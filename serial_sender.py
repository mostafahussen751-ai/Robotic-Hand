
import serial
import time

# ESP32 connection settings
PORT = "COM3"
BAUD_RATE = 115200

def connect_esp32():
    try:
        esp32 = serial.Serial(
            port=PORT,
            baudrate=BAUD_RATE,
            timeout=1
        )

        time.sleep(2)
        print("ESP32 Connected Successfully!")

        return esp32

    except serial.SerialException as error:
        print("Connection Error:", error)
        return None


def send_finger_data(esp32, finger_data):

    if esp32 is None or not esp32.is_open:
        return

    message = "".join(str(value) for value in finger_data)

    esp32.write((message + "\n").encode("utf-8"))

    print("Sent:", message)


if __name__ == "__main__":

    # Example data for testing
    test_data = [1, 0, 1, 0, 1]

    print("Test Data:", test_data)
    print("Message:", "".join(map(str, test_data)))
