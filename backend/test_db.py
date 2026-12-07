
from sqlalchemy import text
from app.database import engine

try:
    with engine.connect() as connection:
        result = connection.execute(
            text("SELECT current_database(), current_user")
        )

        database, user = result.fetchone()

        print("PostgreSQL connection successful!")
        print(f"Database: {database}")
        print(f"User: {user}")

except Exception as e:
    print("Database connection failed!")
    print(e)
