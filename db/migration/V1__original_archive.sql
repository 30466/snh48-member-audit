-- One frozen copy for reference. Live profile edits stay in the upstream member database.
CREATE TABLE member_snapshot (
    唯一ID INT PRIMARY KEY,
    姓名 VARCHAR(255), 口袋ID VARCHAR(50), 期数 VARCHAR(255), 昵称 VARCHAR(255),
    缩写 VARCHAR(255), 身高 VARCHAR(255), 出生地 VARCHAR(255), 爱好 VARCHAR(255),
    星座 VARCHAR(255), 入团时间 VARCHAR(255), 所属团体 VARCHAR(255), 所属队伍 VARCHAR(255),
    生日 VARCHAR(255), 创建时间 VARCHAR(255), 更新时间 VARCHAR(255), 状态 VARCHAR(255),
    官网 VARCHAR(255), 状态码 VARCHAR(50), 经历 TEXT, 口号 VARCHAR(255), SID VARCHAR(50),
    头像 VARCHAR(255), 全身照 TEXT, 历史队服照 TEXT, 历史公式照 TEXT,
    出生日期 VARCHAR(255), 退团时间 VARCHAR(255), 拼音 VARCHAR(255), 特长 VARCHAR(255),
    血型 VARCHAR(10), INDEX (SID), INDEX (姓名)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE photo_files (
    sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    extension ENUM('jpg','png','webp') NOT NULL,
    byte_length INT UNSIGNED NOT NULL CHECK (byte_length > 0),
    storage_path VARCHAR(96) GENERATED ALWAYS AS
        (CONCAT('images/', LEFT(sha256,2), '/',sha256,'.',extension)) STORED
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE original_photos (
    member_id INT NOT NULL,
    kind ENUM('avatar','full_body','uniform_history','portrait_history') NOT NULL,
    position_no INT UNSIGNED NOT NULL CHECK (position_no > 0),
    original_path TEXT NOT NULL,
    fetch_status VARCHAR(24) NOT NULL,
    observed_at DATETIME NULL COMMENT 'UTC file retrieval, not date of photo',
    file_sha CHAR(64) CHARACTER SET ascii COLLATE ascii_bin,
    PRIMARY KEY (member_id,kind,position_no),
    FOREIGN KEY (member_id) REFERENCES member_snapshot(唯一ID),
    FOREIGN KEY (file_sha) REFERENCES photo_files(sha256),
    CHECK ((fetch_status='ok') = (file_sha IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
