"""Assert private test outputs using the access controls of the current OS."""

import os
import stat
from pathlib import Path


def assert_private_file(path: Path) -> None:
    if os.name != "nt":
        assert stat.S_IMODE(path.stat().st_mode) == 0o600
        return

    import win32security as security

    descriptor = security.GetNamedSecurityInfo(
        str(path),
        security.SE_FILE_OBJECT,
        security.OWNER_SECURITY_INFORMATION | security.DACL_SECURITY_INFORMATION,
    )
    owner = security.ConvertSidToStringSid(descriptor.GetSecurityDescriptorOwner())
    # Windows represents owner rights, Local System and administrators as separate SIDs.
    private_principals = {owner, "S-1-3-4", "S-1-5-18", "S-1-5-32-544"}
    acl = descriptor.GetSecurityDescriptorDacl()
    assert acl is not None
    for i in range(acl.GetAceCount()):
        header, _, principal = acl.GetAce(i)
        if header[0] != security.ACCESS_DENIED_ACE_TYPE:
            assert header[0] == security.ACCESS_ALLOWED_ACE_TYPE
            assert security.ConvertSidToStringSid(principal) in private_principals
