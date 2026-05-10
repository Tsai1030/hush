"""Boto3-based S3/MinIO client wrapper.

Bucket existence is ensured at startup. Presigned URL generation is local-only
(no network), so it stays sync inside async handlers.
"""

from __future__ import annotations

import logging
from functools import lru_cache

import boto3
from botocore.client import Config
from botocore.exceptions import ClientError

from src.config import settings

logger = logging.getLogger(__name__)


@lru_cache
def s3_client():
    return boto3.client(
        "s3",
        endpoint_url=settings.s3_endpoint_url,
        aws_access_key_id=settings.s3_access_key,
        aws_secret_access_key=settings.s3_secret_key,
        region_name=settings.s3_region,
        config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
    )


def ensure_bucket() -> None:
    client = s3_client()
    bucket = settings.s3_bucket
    try:
        client.head_bucket(Bucket=bucket)
    except ClientError as exc:
        code = exc.response.get("Error", {}).get("Code")
        if code in ("404", "NoSuchBucket"):
            logger.info("Creating S3 bucket: %s", bucket)
            client.create_bucket(Bucket=bucket)
        else:
            raise


def presigned_put_url(storage_key: str, mime: str, expires_in: int = 600) -> str:
    return s3_client().generate_presigned_url(
        ClientMethod="put_object",
        Params={
            "Bucket": settings.s3_bucket,
            "Key": storage_key,
            "ContentType": mime,
        },
        ExpiresIn=expires_in,
    )


def presigned_get_url(storage_key: str, expires_in: int = 600) -> str:
    return s3_client().generate_presigned_url(
        ClientMethod="get_object",
        Params={
            "Bucket": settings.s3_bucket,
            "Key": storage_key,
        },
        ExpiresIn=expires_in,
    )
