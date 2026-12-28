FROM docker.io/library/python:3.13-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && mkdir /state && chown 10001 /state
ENV AM_STATE=/state AM_LIBRARY=/music/gigajam AM_EXTRA=/music/midi PYTHONDONTWRITEBYTECODE=1
COPY . .
USER 10001:10001
EXPOSE 8000
CMD ["sh", "deploy/start"]
