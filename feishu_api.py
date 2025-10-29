#!/usr/bin/env python3
"""
飞书API模块
实现飞书在线表格数据读取功能
"""

import requests
import json
import time
from typing import Dict, List, Optional, Any
from dataclasses import dataclass
from urllib.parse import urljoin


@dataclass
class FeishuConfig:
    """飞书配置"""
    app_id: str
    app_secret: str
    base_url: str = "https://open.feishu.cn"


class FeishuAPIError(Exception):
    """飞书API异常"""
    pass


class FeishuAPI:
    """飞书API客户端"""
    
    def __init__(self, config: FeishuConfig):
        self.config = config
        self.access_token = None
        self.token_expires_at = 0
        self.session = requests.Session()
        
    def _get_tenant_access_token(self) -> str:
        """获取租户访问令牌"""
        if self.access_token and time.time() < self.token_expires_at:
            return self.access_token
            
        url = urljoin(self.config.base_url, "/open-apis/auth/v3/tenant_access_token/internal")
        
        payload = {
            "app_id": self.config.app_id,
            "app_secret": self.config.app_secret
        }
        
        headers = {
            "Content-Type": "application/json; charset=utf-8"
        }
        
        try:
            response = self.session.post(url, json=payload, headers=headers)
            response.raise_for_status()
            
            data = response.json()
            if data.get("code") != 0:
                raise FeishuAPIError(f"获取访问令牌失败: {data.get('msg', '未知错误')}")
                
            self.access_token = data["tenant_access_token"]
            # 提前5分钟过期
            self.token_expires_at = time.time() + data["expire"] - 300
            
            return self.access_token
            
        except requests.RequestException as e:
            raise FeishuAPIError(f"网络请求失败: {str(e)}")
    
    def _make_request(self, method: str, endpoint: str, **kwargs) -> Dict[str, Any]:
        """发起API请求"""
        token = self._get_tenant_access_token()
        
        url = urljoin(self.config.base_url, endpoint)
        
        headers = kwargs.pop("headers", {})
        headers.update({
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json; charset=utf-8"
        })
        
        try:
            response = self.session.request(method, url, headers=headers, **kwargs)
            response.raise_for_status()
            
            data = response.json()
            if data.get("code") != 0:
                raise FeishuAPIError(f"API请求失败: {data.get('msg', '未知错误')}")
                
            return data
            
        except requests.RequestException as e:
            raise FeishuAPIError(f"网络请求失败: {str(e)}")
    
    def get_spreadsheet_info(self, spreadsheet_token: str) -> Dict[str, Any]:
        """获取电子表格信息"""
        endpoint = f"/open-apis/sheets/v3/spreadsheets/{spreadsheet_token}"
        return self._make_request("GET", endpoint)
    
    def get_sheets(self, spreadsheet_token: str) -> List[Dict[str, Any]]:
        """获取工作表列表"""
        endpoint = f"/open-apis/sheets/v3/spreadsheets/{spreadsheet_token}/sheets/query"
        response = self._make_request("GET", endpoint)
        return response.get("data", {}).get("sheets", [])
    
    def read_range(self, spreadsheet_token: str, range_spec: str, 
                   value_render_option: str = "ToString",
                   date_time_render_option: str = "FormattedString") -> List[List[str]]:
        """读取指定范围的数据"""
        # 构建完整的URL，包含查询参数
        endpoint = f"/open-apis/sheets/v2/spreadsheets/{spreadsheet_token}/values/{range_spec}"
        
        # 将参数作为URL查询参数传递，使用正确的参数名
        params = {
            "valueRenderOption": value_render_option,
            "dateTimeRenderOption": date_time_render_option
        }
        
        response = self._make_request("GET", endpoint, params=params)
        return response.get('data', {}).get('valueRange', {}).get('values', [])
    
    def read_multiple_ranges(self, spreadsheet_token: str, ranges: List[str],
                           value_render_option: str = "ToString",
                           date_time_render_option: str = "FormattedString") -> Dict[str, Any]:
        """读取多个范围的数据"""
        endpoint = f"/open-apis/sheets/v2/spreadsheets/{spreadsheet_token}/values_batch_get"
        
        params = {
            "ranges": ",".join(ranges),
            "valueRenderOption": value_render_option,
            "dateTimeRenderOption": date_time_render_option
        }
        
        return self._make_request("GET", endpoint, params=params)
    
    def get_sheet_data_as_dataframe(self, spreadsheet_token: str, sheet_id: str = None, 
                                  range_spec: str = None) -> 'pd.DataFrame':
        """获取工作表数据并转换为DataFrame"""
        import pandas as pd
        
        # 如果没有指定sheet_id，获取第一个工作表
        if not sheet_id:
            sheets = self.get_sheets(spreadsheet_token)
            if not sheets:
                raise FeishuAPIError("电子表格中没有工作表")
            sheet_id = sheets[0]["sheet_id"]
        
        # 如果没有指定范围，读取整个工作表
        if not range_spec:
            range_spec = f"{sheet_id}!A:Z"  # 默认读取A到Z列
        elif "!" not in range_spec:
            range_spec = f"{sheet_id}!{range_spec}"
        
        try:
            values = self.read_range(spreadsheet_token, range_spec)
            
            if not values:
                return pd.DataFrame()
            
            # 转换为DataFrame
            df = pd.DataFrame(values)
            
            # 如果第一行看起来像标题，设置为列名
            if len(df) > 1:
                # 检查第一行是否都是字符串且不为空
                first_row = df.iloc[0]
                if all(isinstance(val, str) and val.strip() for val in first_row if pd.notna(val)):
                    df.columns = first_row
                    df = df.drop(df.index[0]).reset_index(drop=True)
            
            return df
            
        except Exception as e:
            raise FeishuAPIError(f"读取表格数据失败: {str(e)}")


def parse_spreadsheet_url(url: str) -> Optional[str]:
    """从飞书表格URL中提取spreadsheet_token"""
    import re
    
    # 匹配飞书表格URL中的token
    patterns = [
        r'/sheets/([a-zA-Z0-9]+)',
        r'spreadsheetToken=([a-zA-Z0-9]+)',
        r'/([a-zA-Z0-9]{20,})'
    ]
    
    for pattern in patterns:
        match = re.search(pattern, url)
        if match:
            return match.group(1)
    
    return None


def validate_feishu_config(config: FeishuConfig) -> bool:
    """验证飞书配置是否有效"""
    if not config.app_id or not config.app_secret:
        return False
    
    try:
        api = FeishuAPI(config)
        api._get_tenant_access_token()
        return True
    except FeishuAPIError:
        return False