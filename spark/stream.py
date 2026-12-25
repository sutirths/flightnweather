"""Kafka-to-Parquet Structured Streaming job; run with the matching Spark Kafka connector."""
import os

from pyspark.sql import SparkSession, functions as F, types as T

spark = SparkSession.builder.appName("flight-weather-stream").getOrCreate()
spark.sparkContext.setLogLevel("WARN")
schema = T.StructType([
    T.StructField("event_id", T.StringType()), T.StructField("source", T.StringType()),
    T.StructField("entity", T.StringType()), T.StructField("collected_at", T.StringType()),
    T.StructField("payload", T.StringType()),
])
raw = (spark.readStream.format("kafka")
       .option("kafka.bootstrap.servers", os.getenv("KAFKA_BOOTSTRAP_SERVERS", "localhost:9092"))
       .option("subscribe", "flight-events,weather-events")
       .option("startingOffsets", "earliest").load())
events = (raw.select(F.from_json(F.col("value").cast("string"), schema).alias("event"))
          .select("event.*").withColumn("event_time", F.to_timestamp("collected_at"))
          .filter(F.col("event_id").isNotNull() & F.col("event_time").isNotNull())
          .withWatermark("event_time", "1 hour").dropDuplicates(["event_id", "event_time"]))
query = (events.writeStream.format("parquet").outputMode("append")
         .option("path", os.getenv("SPARK_OUTPUT_PATH", "data/stream/events"))
         .option("checkpointLocation", os.getenv("SPARK_CHECKPOINT_PATH", "data/stream/checkpoints/events"))
         .partitionBy("entity").start())
query.awaitTermination()
