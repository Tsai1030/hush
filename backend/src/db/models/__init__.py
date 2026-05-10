from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    pass


from src.db.models.user import User  # noqa: E402, F401
from src.db.models.device import Device  # noqa: E402, F401
from src.db.models.key_package import KeyPackage  # noqa: E402, F401
from src.db.models.recovery_backup import RecoveryBackup  # noqa: E402, F401
from src.db.models.conversation import Conversation  # noqa: E402, F401
from src.db.models.conversation_member import ConversationMember  # noqa: E402, F401
from src.db.models.message import Message  # noqa: E402, F401
from src.db.models.message_envelope import MessageEnvelope  # noqa: E402, F401
from src.db.models.message_receipt import MessageReceipt  # noqa: E402, F401
from src.db.models.media_object import MediaObject  # noqa: E402, F401
from src.db.models.contact import Contact  # noqa: E402, F401
from src.db.models.message_reaction import MessageReaction  # noqa: E402, F401
from src.db.models.push_subscription import PushSubscription  # noqa: E402, F401
