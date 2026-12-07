from app.services.gemini_service import test_gemini_connection

try:
    response = test_gemini_connection()

    print("Gemini API connected successfully!")
    print("Response:", response)

except Exception as e:
    print("Gemini connection failed!")
    print("Error:", e)